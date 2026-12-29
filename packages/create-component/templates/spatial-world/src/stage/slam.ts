/**
 * 砸入：后一幕里的一样重东西先掉进前一幕的画面，落地那一下把前一幕砸成碎块，碎块带着还在动的画面飞出去，露出后一幕。
 * 幕表里写 enter: {slam: t => ({at: 它在哪, size: 多大})}，见 scenes.ts。它怎么掉、怎么弹两下，用下面的 dropped。
 *
 * 两边每一帧都现画：掉下来的是真的那样东西，光、影子都是后一幕的；碎块上贴的是前一幕这一刻的画面。
 *
 * 分量是这几样一起给的，先后别乱：前一幕朝落点压过来、糊开，四周暗下去；影子比东西先到；落地画面一沉、一弹；
 * 一圈波从落点推开，后一幕跟着扭一下；尘土和细屑跟在波后面，碎块的影子扫过地面。一秒多全收干净。
 */
import type * as THREE from 'three';
import {cross, dot} from './joins';
import {clamp01, ease, seededRandom, type V3} from './maths';
import type {Area} from './road';
import type {CameraPose} from './types';

/** 砸进来的那样东西：中心、半径多大（要整个装得下），写在后一幕的坐标里。floor 是地面多高，不写就是东西的最低处 */
export type Falling = {at: V3; size: number; floor?: number};
export type Slam = {
  slam: Falling | ((t: number) => Falling);
  /** 碎成几块，不写 90 */ pieces?: number; /** 炸得多猛，不写 1 */ force?: number; /** 碎块的断口是什么颜色 */ edge?: V3;
};
/** 一处砸入：hit 是第几秒落地，碎块飞 takes 秒 */
export type Slamming = Omit<Slam, 'slam'> & {slam: (t: number) => Falling; hit: number; takes: number};
/** 落地前几秒开始看得见它 */
export const FALL = 0.7;

/**
 * 重东西怎么落：s 是离落地还有几秒，负的是还没到。返回离地多高、歪了多少（弧度）。
 *   const {up, rock} = dropped(t - hit, {from: 14});   ball.place(0, [0, R + up, 0], [1, 1, 1], [rock, 0, 0]);
 * from 是从多高掉下来，takes 几秒落地；bounce 是弹起来多高（from 的几成），越重越小。落定前弹两下、晃几下，一秒多才停。
 */
export function dropped(s: number, {from, takes = 0.5, bounce = 0.02, rock = 0.05}: {from: number; takes?: number; bounce?: number; rock?: number}) {
  if (s <= 0) { const u = Math.max(0, 1 + s / takes); return {up: from * (1 - u * u), rock: 0}; }
  let [rest, high] = [s, from * bounce];
  for (let i = 0; i < 3; i += 1, high *= 0.16) {
    const air = 2 * takes * Math.sqrt(high / from);
    if (rest < air) { const v = (2 * rest) / air - 1; return {up: high * (1 - v * v), rock: rock * Math.exp(-3.4 * s) * Math.sin(s * 15)}; }
    rest -= air;
  }
  return {up: 0, rock: rock * Math.exp(-3.4 * s) * Math.sin(s * 15)};
}

/** 落地前压过来的那一下，几秒；前一幕放大几倍，u 从 0 到 1 */
const PRESS = 0.54, pressed = (u: number) => 1 + 0.16 * u * u + 0.42 * u ** 4;

/** 重重一下以后，从落点推开的一圈波、跟在后面的一圈灰。q 是离落点多远（画面半高是 1），t 是过了几秒 */
export const DUST_GLSL = /* glsl */ `
uniform sampler2D uGrit;   // createGrit 给的一张随机数
float dice_(vec2 p){ return texelFetch(uGrit, ivec2(floor(p)) & 127, 0).r; }
float puff_(vec2 p){
  float sum = 0., big = .55;
  for (int i = 0; i < 4; i++) { vec2 f = fract(p); sum += big*texture2D(uGrit, (floor(p) + f*f*(3. - 2.*f) + .5)/128.).r; p = p*2.13 + 7.; big *= .5; }
  return sum;
}
/** 波越走越慢、越走越弱，返回这里往外斜了多少 */
float rippled(float r, float t){ float x = r - .06 - 1.75*(1. - exp(-2.3*t)); return (cos(34.*x) - 2.24*x*sin(34.*x))*exp(-38.*x*x - 2.6*t); }
/** x 是灰盖住几成，y 是灰里的疏密 */
vec2 dusty(vec2 q, float t){
  float r = length(q); vec2 way = q/max(r, 1e-4); float ring = (r*(.86 + .3*puff_(way*1.7 + 3.)) - .16 - 1.5*(1. - exp(-2.4*t)))/(.1 + .34*t), much = exp(-ring*ring*(ring > 0. ? 3.2 : 1.1) - 2.7*t);
  if (much < .006) return vec2(0.);
  vec2 roll = q - way*(1.1*(1. - exp(-2.4*t))); float cloud = .6*puff_(roll*4.5 + way*.8) + .4*puff_(roll*13. - way*t);
  return vec2(min(.9*much*smoothstep(.02, .1, t)*smoothstep(.3, .7, cloud), .8), cloud);
}`;

export function createGrit(three: typeof THREE) {
  const random = seededRandom(7), grit = new three.DataTexture(Uint8Array.from({length: 128 * 128}, () => random() * 256), 128, 128, three.RedFormat);
  Object.assign(grit, {wrapS: three.RepeatWrapping, wrapT: three.RepeatWrapping, minFilter: three.LinearFilter, magFilter: three.LinearFilter, needsUpdate: true});
  return grit;
}

const HEAD = /* glsl */ `
vec3 plain_(vec3 c){ return pow(max(c, 0.), vec3(2.2)); }
vec3 shown_(vec3 c){ return pow(max(c, 0.), vec3(1./2.2)); }`;
/** 掉下来的那样东西这一帧占画面哪一块，还没进画面就没有。落地前后一幕只画这一块 */
export function fallingAt({slam}: Slamming, t: number, {eye, look, up, fov}: CameraPose, aspect: number, fps = 30): Area | undefined {
  const [x0, y0, z0] = [0, 1, 2].map(i => look[i]! - eye[i]!) as V3, far = Math.hypot(x0, y0, z0), z: V3 = [x0 / far, y0 / far, z0 / far], side = cross(z, up), long = Math.hypot(...side), x = side.map(v => v / long) as V3, y = cross(x, z), tall = Math.tan((fov * Math.PI) / 360);
  let [left, low, right, high] = [1, 1, 0, 0];
  for (const s of [t, t - 1 / fps]) {
    const {at, size} = slam(s), d = at.map((v, i) => v - eye[i]!) as V3, deep = Math.max(dot(d, z) - size, 1e-3), [u, v, r] = [dot(d, x) / (dot(d, z) * tall * aspect), dot(d, y) / (dot(d, z) * tall), size / (deep * tall)];
    [left, low, right, high] = [Math.min(left, 0.5 + (u - r / aspect) / 2), Math.min(low, 0.5 + (v - r) / 2), Math.max(right, 0.5 + (u + r / aspect) / 2), Math.max(high, 0.5 + (v + r) / 2)];
  }
  [left, low, right, high] = [Math.max(0, left), Math.max(0, low), Math.min(1, right), Math.min(1, high)];
  return right > left && high > low ? {x: left, y: low, w: right - left, h: high - low} : undefined;
}

const THING = /* glsl */ `varying vec2 vUv; uniform sampler2D uNew; uniform sampler2D uDepth; uniform vec2 uClip; uniform vec4 uThing; uniform float uFloor; uniform vec2 uPixel; uniform vec3 uAhead; uniform vec3 uAcross; uniform vec3 uAbove;
${HEAD}
float inside(vec2 uv){   // 这一点是不是掉下来的那样东西
  if (uv.x < 0. || uv.y < 0. || uv.x > 1. || uv.y > 1.) return 0.;
  float z = texture2D(uDepth, uv).x; if (z > .999999) return 0.;
  vec3 p = (uAhead + uAcross*(uv.x*2. - 1.) + uAbove*(uv.y*2. - 1.))*(uClip.x*uClip.y/mix(uClip.y, uClip.x, z));
  return step(length(p - uThing.xyz), uThing.w)*step(uFloor, p.y);
}
`;
/** 落地之前：后一幕里只取那样东西，沿着它掉下来的方向拖开，叠在前一幕上。前一幕朝落点压过来，四周的光被挤出去，影子先到 */
const FALLING = /* glsl */ `${THING} uniform sampler2D uOld; uniform vec2 uGo; uniform vec4 uPoint; uniform float uWide; uniform float uAspect;   // uPoint：落点、压到几成、放大几倍
void main(){
  float shift = fract(52.9829189*fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))), a = 0., k3 = uPoint.z*uPoint.z*uPoint.z; vec3 sum = vec3(0.), old = vec3(0.); vec2 from = vUv - uPoint.xy;
  for (int i = 0; i < 16; i++) {
    float u = (float(i) + shift)/16.; old += plain_(texture2D(uOld, uPoint.xy + from/(uPoint.w*(1. + .16*k3*(u - .5)))).rgb); vec2 uv = vUv + uGo*(u - .5) + (vec2(u, fract(float(i)*.618 + shift)) - .5)*uPixel;
    float k = inside(uv); a += k; if (k > 0.) sum += plain_(texture2D(uNew, uv).rgb);
  }
  float far = length(from*vec2(uAspect, 1.6)), rim = smoothstep(.25, .75, length(from*vec2(1., .8)));
  old *= (1. - .6*smoothstep(0., 1., uPoint.z)*rim)*(1. - .72*uPoint.z*exp(-max(far - uWide, 0.)*(14. - 6.*uPoint.z)));
  gl_FragColor = vec4(shown_(old/16.*(1. - a/16.) + sum/16.), 1.);
}`;
const FLAT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';

export function createSlam(three: typeof THREE) {
  const scene = new three.Scene(), flat = new three.OrthographicCamera(-1, 1, 1, -1, 0, 1), quad = new three.Mesh<THREE.BufferGeometry, THREE.Material>(new three.PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  scene.add(quad);
  const pass = (uniforms: Record<string, {value: unknown}>, fragmentShader: string, more: Partial<THREE.ShaderMaterialParameters> = {}) => new three.ShaderMaterial({uniforms, vertexShader: FLAT, fragmentShader, depthTest: false, depthWrite: false, toneMapped: false, ...more});
  const f = {
    uOld: {value: null as THREE.Texture | null}, uNew: {value: null as THREE.Texture | null}, uDepth: {value: null as THREE.Texture | null}, uClip: {value: new three.Vector2()}, uThing: {value: new three.Vector4()}, uFloor: {value: 0}, uGo: {value: new three.Vector2()}, uPixel: {value: new three.Vector2()},
    uAhead: {value: new three.Vector3()}, uAcross: {value: new three.Vector3()}, uAbove: {value: new three.Vector3()}, uPoint: {value: new three.Vector4()}, uWide: {value: 0}, uAspect: {value: 1},
  };
  const falling = pass(f, FALLING), grit = createGrit(three);
  const add = pass({uOne: {value: null}, uShare: {value: 1}}, 'varying vec2 vUv; uniform sampler2D uOne; uniform float uShare; void main(){ gl_FragColor = texture2D(uOne, vUv)*uShare; }', {blending: three.CustomBlending, blendSrc: three.OneFactor, blendDst: three.OneFactor, blendSrcAlpha: three.OneFactor, blendDstAlpha: three.OneFactor, transparent: true});
  // 落地以后：碎块盖在后一幕上，砸下来的那样东西在它们前面，头几帧一直看得见。一圈波推过后一幕，尘土跟在它后面
  const over = pass({...f, uBits: {value: null}, uFront: {value: 0}, uSince: {value: 0}, uGrit: {value: grit}, uDust: {value: new three.Vector3()}}, `${THING} ${DUST_GLSL} uniform sampler2D uBits; uniform float uFront; uniform vec4 uPoint; uniform float uAspect; uniform float uSince; uniform vec3 uDust;
    void main(){
      vec2 wide = vec2(uAspect, 1.), q = (vUv - uPoint.xy)*wide; float r = length(q), t = uSince; vec2 way = q/max(r, 1e-4);
      float slope = rippled(r, t);
      vec3 now = plain_(texture2D(uNew, clamp(vUv - way*slope*.0085/wide, 0., 1.)).rgb)*(1. + .16*slope*dot(way, vec2(-.51, .86)))*(1. - .1*exp(-5.*t)*smoothstep(.2, 1.2, r));
      // 碎块投在后一幕上的影子，离得越远越淡
      float dark = 0.; for (int i = 0; i < 4; i++) dark += texture2D(uBits, vUv + (vec2(-.010, .021) + .006*vec2(float(i & 1) - .5, float(i >> 1) - .5))*(1. + 1.6*t)).a;
      now *= 1. - .13*dark*exp(-1.6*t);
      vec4 b = texture2D(uBits, vUv); float k = 0.;
      if (uFront > 0.) for (int i = 0; i < 8; i++) k += inside(vUv + (vec2(float(i) + .5, mod(float(i)*5., 8.) + .5)/8. - .5)*uPixel)/8.;
      if (k > 0.) now = mix(now, plain_(texture2D(uNew, vUv).rgb), k*uFront);
      now = now*(1. - b.a*(1. - k*uFront)) + b.rgb*(1. - k*uFront);
      vec2 dust = dusty(q, t); now = mix(now, uDust*(.6 + .8*dust.y), dust.x*(1. - .8*k*uFront));
      gl_FragColor = vec4(shown_(now), 1.);
    }`);

  // ---------------------------------------------------------------- 碎块：围着落点，近处碎、远处大
  const u = {uOld: {value: null as THREE.Texture | null}, uTime: {value: 0}, uForce: {value: 1}, uHalf: {value: new three.Vector2()}, uHit: {value: new three.Vector2()}, uNear: {value: pressed(1)}, uEdge: {value: new three.Vector3()}};
  const bits = new three.ShaderMaterial({
    uniforms: u, side: three.DoubleSide, toneMapped: false,
    vertexShader: /* glsl */ `attribute vec2 aHome; attribute vec4 aLuck; attribute float aKind; uniform float uTime; uniform float uForce; uniform vec2 uHit; uniform vec2 uHalf; varying vec2 vAt; varying vec3 vN; varying float vKind; varying vec3 vP;
      vec3 turn(vec3 v, vec3 k, float a){ return v*cos(a) + cross(k, v)*sin(a) + k*dot(k, v)*(1. - cos(a)); }
      void main(){
        vec2 out_ = aHome - uHit; float far = length(out_); vec2 way = out_/max(far, 1e-3);
        float s = max(uTime - far*.075 - .07*aLuck.x*far, 0.), hard = uForce*(.55 + .9*aLuck.y)/(.32 + far);
        vec3 go = vec3(way*hard*1.9 + (aLuck.zw - .5)*.5, hard*(1.1 + 1.6*aLuck.z));
        float drag = .8, run = (1. - exp(-drag*s))/drag;
        vec3 mid = vec3(aHome, 0.) + go*run - vec3(0., 3.4*s*s, 0.);
        vec3 axis = normalize(vec3(-way.y, way.x, 0.) + (aLuck.yzw - .5)*1.3);
        float spin = (1.6*hard + 1.4*aLuck.w)*run*1.7;
        vec3 p = mid + turn(position, axis, spin); if (aKind > 2.5) p += go*exp(-drag*s)*.0042*step(1e-4, s)*sign(position.x);   // 细屑飞得快，顺着去向拉长
        vAt = aHome + position.xy; vN = turn(normal, axis, spin); vKind = aKind; vP = p;
        gl_Position = projectionMatrix*viewMatrix*vec4(p, 1.);
      }`,
    fragmentShader: /* glsl */ `uniform sampler2D uOld; uniform vec2 uHalf; uniform vec2 uHit; uniform float uNear; uniform float uTime; uniform vec3 uEdge; varying vec2 vAt; varying vec3 vN; varying float vKind; varying vec3 vP; ${HEAD}
      const vec3 SUN = vec3(-.46, .53, .71), WARM = vec3(1.16, 1.02, .84), COOL = vec3(.25, .31, .43);
      void main(){
        vec3 n = normalize(vN); if (dot(n, vec3(0., 0., 3.4) - vP) < 0.) n = -n;
        vec3 light = (WARM*max(dot(n, SUN), 0.) + COOL)/(WARM*SUN.z + COOL);
        vec3 c = vKind < .5 ? plain_(texture2D(uOld, (uHit + (vAt - uHit)/uNear)/uHalf*.5 + .5).rgb) : uEdge*(vKind > 1.5 && vKind < 2.5 ? .42 + .16*sin(vAt.y*70. + 6.*sin(vAt.x*3.)) + .1*sin(vAt.y*190. + 9.*sin(vAt.x*2.)) : 1.);
        light *= 1. - .6*smoothstep(.5, 1.5, length((vAt - uHit)/uHalf*vec2(1., .8)))*exp(-uTime*7.);   // 落地前暗下去的四周，再慢慢亮回来
        gl_FragColor = vec4(c*light, 1.);
      }`,
  });
  const lens = new three.PerspectiveCamera((Math.atan(1 / 3.4) * 360) / Math.PI, 1, 0.05, 40), pieces = new three.Mesh<THREE.BufferGeometry, THREE.Material>(new three.BufferGeometry(), bits), group = new three.Scene();
  lens.position.z = 3.4;
  pieces.frustumCulled = false;
  group.add(pieces);
  let made = '';
  const shatter = (aspect: number, [hx, hy]: [number, number], count: number) => {
    const key = [aspect, hx, hy, count].map(v => v.toFixed(3)).join();
    if (key === made) return;
    made = key;
    const random = seededRandom(1453), spots = Array.from({length: count}, (_, i): [number, number] => {
      if (i % 4 === 3) return [(random() * 2 - 1) * aspect, random() * 2 - 1];
      const a = i * 2.4 + random(), far = 0.05 + 2.1 * ((i + random()) / count) ** 1.25;
      return [hx + Math.cos(a) * far, hy + Math.sin(a) * far * 0.8];
    }).filter(([x, y]) => Math.abs(x) < aspect && Math.abs(y) < 1);
    const [position, normal, home, luck, kind]: number[][] = [[], [], [], [], []], THICK = 0.05;
    for (const [x, y] of spots) {
      let cell: [number, number][] = [[-aspect, -1], [aspect, -1], [aspect, 1], [-aspect, 1]];
      for (const [p, q] of spots) {
        if (p === x && q === y) continue;
        const [nx, ny, m] = [p - x, q - y, (p * p + q * q - x * x - y * y) / 2], side = ([a, b]: [number, number]) => a * nx + b * ny - m;   // 离哪个点近就归哪一块
        cell = cell.flatMap((a, i) => { const b = cell[(i + 1) % cell.length]!, [s, r] = [side(a), side(b)], cut: [number, number][] = s * r < 0 ? [[a[0] + ((b[0] - a[0]) * s) / (s - r), a[1] + ((b[1] - a[1]) * s) / (s - r)]] : []; return s <= 0 ? [a, ...cut] : cut; });
        if (!cell.length) break;
      }
      if (cell.length < 3) continue;
      const [cx, cy] = [0, 1].map(k => cell.reduce((sum, p) => sum + p[k]!, 0) / cell.length) as [number, number], own = [random(), random(), random(), random()];
      const put = (points: [number, number, number][], n: V3, of: number) => { for (const [a, b, z] of points) { position.push(a - cx, b - cy, z); normal.push(...n); home.push(cx, cy); luck.push(...own); kind.push(of); } };
      cell.forEach((a, i) => {
        const b = cell[(i + 1) % cell.length]!, long = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, n: V3 = [(b[1] - a[1]) / long, (a[0] - b[0]) / long, 0];
        put([[cx, cy, 0], [...a, 0], [...b, 0]], [0, 0, 1], 0);
        put([[cx, cy, -THICK], [...b, -THICK], [...a, -THICK]], [0, 0, -1], 2);
        put([[...a, 0], [...a, -THICK], [...b, 0], [...b, 0], [...a, -THICK], [...b, -THICK]], n, 1);
      });
    }
    // 细屑：又小又快，从落点附近崩出来，大块还没动它们已经到了边上
    for (let i = 0; i < CHIPS; i += 1) {
      const a = random() * 6.283, far = 0.03 + 0.3 * random(), size = 0.007 + 0.026 * random() ** 3, own = [random(), 0.35 + 0.8 * random(), 0.3 + 0.7 * random(), random()], corners = [0, 1, 2].map((k): V3 => { const b = k * 2.1 + random(); return [Math.cos(b) * size, Math.sin(b) * size * (0.35 + 0.5 * random()), 0]; });
      for (const [list, z] of [[corners, 1], [[...corners].reverse(), -1]] as const) for (const [x, y] of list) { position.push(x, y, z * size * 0.2); normal.push(0, 0, z); home.push(hx + Math.cos(a) * far, hy + Math.sin(a) * far); luck.push(...own); kind.push(3); }
    }
    pieces.geometry.dispose();
    pieces.geometry = new three.BufferGeometry();
    for (const [name, list, size] of [['position', position, 3], ['normal', normal, 3], ['aHome', home, 2], ['aLuck', luck, 4], ['aKind', kind, 1]] as const) pieces.geometry.setAttribute(name, new three.Float32BufferAttribute(list, size));
  };
  const one = new three.WebGLRenderTarget(2, 2, {type: three.HalfFloatType}), all = new three.WebGLRenderTarget(2, 2, {type: three.HalfFloatType, depthBuffer: false});
  const spot = new three.Vector3(), TIMES = 5, CHIPS = 98;

  return {
    /** old 是前一幕的画面，now 是后一幕的，depth、camera 是画后一幕时的深度和镜头，before 是前一瞬间 */
    render(renderer: THREE.WebGLRenderer, old: THREE.Texture, now: THREE.Texture, depth: THREE.Texture | null, camera: THREE.PerspectiveCamera, slamming: Slamming, t: number, width: number, height: number, target: THREE.WebGLRenderTarget | null, fps = 30) {
      const {slam, hit, pieces: count = 90, force = 1, edge = [0.3, 0.26, 0.22]} = slamming, aspect = width / height, clear = renderer.autoClear, color = renderer.getClearColor(new three.Color()), alpha = renderer.getClearAlpha();
      const where = (s: number) => { const {at} = slam(s), p = spot.set(...at).project(camera); return [p.x * 0.5 + 0.5, p.y * 0.5 + 0.5] as [number, number]; };
      const draw = (material: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null) => { quad.material = material; renderer.setRenderTarget(to); renderer.render(scene, flat); };
      renderer.autoClear = false;
      // 那样东西在画面的哪些像素上：照深度算出每个像素在世界里的位置，落在 at、size 那个球里、又在地面以上的就是
      const {at: middle, size, floor = middle[1] - size} = slam(t), eye = camera.position, tall = Math.tan((camera.fov * Math.PI) / 360);
      f.uAspect.value = aspect;
      f.uNew.value = now;
      f.uDepth.value = depth;
      f.uClip.value.set(camera.near, camera.far);
      f.uThing.value.set(middle[0] - eye.x, middle[1] - eye.y, middle[2] - eye.z, size);
      f.uFloor.value = floor + size * 0.01 - eye.y;
      f.uPixel.value.set(1 / width, 1 / height);
      f.uAcross.value.setFromMatrixColumn(camera.matrixWorld, 0).multiplyScalar(tall * camera.aspect);
      f.uAbove.value.setFromMatrixColumn(camera.matrixWorld, 1).multiplyScalar(tall);
      f.uAhead.value.setFromMatrixColumn(camera.matrixWorld, 2).negate();
      if (t < hit) {
        const [a, b] = [where(t), where(t - 0.55 / fps)], land = where(hit);
        f.uOld.value = old;
        f.uGo.value.set(a[0] - b[0], a[1] - b[1]);
        const u = clamp01(1 + (t - hit) / PRESS);
        f.uPoint.value.set(...land, u, pressed(u));
        f.uWide.value = (size / (Math.max(spot.set(...middle).distanceTo(eye), size) * tall)) * 0.5 * (1.35 - 0.35 * u);
        draw(falling, target);
      } else {
        const [x, y] = where(hit), at: [number, number] = [Math.max(-0.8, Math.min(0.8, x * 2 - 1)) * aspect, Math.max(-0.8, Math.min(0.8, y * 2 - 1))];
        shatter(aspect, at, count);
        for (const canvas of [one, all]) if (canvas.width !== width || canvas.height !== height) canvas.setSize(width, height);
        lens.aspect = aspect;
        lens.updateProjectionMatrix();
        lens.updateMatrixWorld();
        u.uOld.value = old;
        u.uForce.value = force;
        u.uHalf.value.set(aspect, 1);
        u.uHit.value.set(...at);
        u.uEdge.value.set(...edge);
        renderer.setClearColor(0, 0);
        renderer.setRenderTarget(all);
        renderer.clear();
        // 快门开着的这一小会儿，取几个瞬间叠起来：飞得快的碎块自己就糊了
        for (let i = 0; i < TIMES; i += 1) {
          u.uTime.value = t - hit + ((i + 0.5) / TIMES) * (0.5 / fps);
          lens.setViewOffset(width, height, (i + 0.5) / TIMES - 0.5, ((i * 3 + 1.5) % TIMES) / TIMES - 0.5, width, height);   // 每次错开不到一个像素，边上就不起锯齿
          renderer.setRenderTarget(one);
          renderer.clear();
          renderer.render(group, lens);
          add.uniforms.uOne!.value = one.texture;
          add.uniforms.uShare!.value = 1 / TIMES;
          draw(add, all);
        }
        renderer.setClearColor(color, alpha);
        over.uniforms.uFront!.value = 1 - ease(0.22, 0.5, t - hit);
        over.uniforms.uBits!.value = all.texture;
        over.uniforms.uSince!.value = t - hit;
        (over.uniforms.uDust!.value as THREE.Vector3).set(0.44, 0.36, 0.27).lerp(u.uEdge.value, 0.3);   // 尘土灰扑扑的，带一点断口的颜色
        f.uPoint.value.set(x, y, 0, 1);
        draw(over, target);
      }
      renderer.autoClear = clear;
    },
    dispose() { for (const part of [falling, add, over, bits, grit, pieces.geometry, quad.geometry, one, all]) part.dispose(); },
  };
}
