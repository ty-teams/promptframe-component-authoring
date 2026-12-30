/**
 * 实体：任何 Three 几何体，画一个或几千个，自动带主光、影子、天光、反射和空气。
 * 机器零件、晶体、楼、粒子球、图表的柱子都用它。
 *
 *   const gears = createSolids(stage, {geometry, count: 3, color: [.6, .45, .2], metal: 1, roughness: .35});
 *   gears.place(0, [0, 1, 0], [1, 1, 1], [0, angle, 0]);   // 每帧按时间摆放
 *   gears.commit();
 *   const shadow = createShadow(stage, [gears], {center: [0, 0, 0], reach: 12});   // 谁投影子
 *   shadow.cover(gears, floor);                             // 谁接受影子
 *   shadow.refresh();                                       // 每帧调用；shadow.mesh 也要放进 objects
 *
 * 想在表面加花纹、窗灯、剖切，传 surface 这段 GLSL。能改：
 *   albedo、rough、metal、glow（自发光）、n（法线）；写 discard 就是剖开
 * 能读：vLocal（物体自己的坐标）、vSize（缩放）、vWorld、vPick（每个实例固定的四个随机数）、uTime、uNoise
 * 现成的两个函数，石头、金属、土都靠它们才不像塑料。花纹粘在东西自己身上，它走、转、弯，外面的 Group 缩放（zoom.ts、chain.ts），都不会滑：
 *   vec4 g = ownNoise(.4);                                  // 从三个方向取噪声，侧面不会拉丝。.4 是多密。一次建的几个花纹各不相同，分几次建的会一样，要错开就传 pick
 *   n = ownBump(n, .4, .2);                                 // 让 g.g 有真的起伏，多密和上一行一致，.2 是最高和最低差多少
 *   n = leaned(n, vOwn, vec3(0., .02, 0.));                 // 起伏是自己算的（钢板鼓一点、铆钉）：传高度沿坐标三个方向各涨多快
 * 自己写的格子、条纹、窗户：用 stripe(x, 宽) 和 fadeDetail(p)，远看才不闪（见 air.ts）。
 * 好几块要连成一片（一圈山、一面拼起来的墙）用 homeNoise(.4) 和 homeBump(n, .4, .2)，坐标是 vHome，朝向是 nHome，也跟着外面的 Group 走
 * 自己配坐标用 noiseOn(坐标, n) 和 bumped(n, 坐标, .2)，粘在东西上的坐标是 vOwn。vWorld 是世界里的位置，问水线、离地多高时用；拿它取花纹，东西一动花纹就在表面滑
 * vSize 会跟着外面的 Group 缩放，除以 vUnit 才是原来的大小。现成材质见 surfaces.ts
 * 传了 through，surface 里还能改 through（透出来的颜色）和 deep（多厚就透不过来）
 * 几何体上可以带自己的顶点数据：geometry.setAttribute('aBark', …)，名字用 a 加大写开头，surface 和 declare 里读 vBark。别和上面这些 v 开头的重名
 * 要自己变形（一张纸卷起来、一条布在飘），传 warp 这段 GLSL，写一个 void warp(inout vec3 p, inout vec3 n)，影子跟着一起变，见 cells.ts
 */
import type * as THREE from 'three';
import {AIR_GLSL, DETAIL_GLSL, GOBO_GLSL, SLOPE_RANGE} from './air';
import {createGrainTexture, FINE_GLSL, findBends, findEdges, grain} from './grain';
import {LAMP_GLSL} from './lamps';
import {mix, seededRandom} from './maths';
import {rockFrom} from './rock';
import type {Stage, V3} from './types';

export const SHADOW_GLSL = /* glsl */ `
uniform sampler2D uShadowMap; uniform mat4 uShadowMatrix; uniform vec3 uShadowOn;
vec2 spread_(int i, float n, float turn){ float a = turn + float(i)*2.4; return vec2(cos(a), sin(a))*sqrt((float(i) + .5)/n); }
/** 左右相邻的两个像素取的点正好相反，calm 一平均就等于取了两倍的点，没有颗粒。上下两行取得一样：有的显卡只按一行求差，上下也错开会剩下一排点子 */
float turn_(){ return step(.5, fract(gl_FragCoord.x*.5))*3.1416; }
/** 主光照得到多少。uShadowOn：x 有没有影子（1 是平常的深浅，大于 1 是朝太阳那边看得更远，深浅按它换算），y 贴图一格多大，z 影子随距离散开多快 */
float sunlight(vec3 p, vec3 n){
  if (uShadowOn.x < .5) return 1.;
  vec4 q = uShadowMatrix*vec4(p + n*uShadowOn.y*2.2, 1.);
  if (any(lessThan(q.xyz, vec3(.002))) || any(greaterThan(q.xyz, vec3(.998)))) return 1.;
  float turn = turn_(), sum = 0., r = .0022;
  vec2 lean = vec2(0.);
  if (uShadowOn.z > 0.) {
    // 先看周围有没有东西挡着、挡在多远的地方，再决定影子边缘多宽。一点都没挡的到这里就结束，不多花时间
    vec3 m = mat3(uShadowMatrix)*n;
    lean = clamp(-.1111*m.xy/min(m.z*uShadowOn.x, -1e-5), -2., 2.);    // 顺着受光面的斜度比较，取得再宽也不会自己挡自己
    float wide = min(uShadowOn.z*.4, .03), found = 0.;
    for (int i = 0; i < 16; i++) {
      float a = turn + float(i)*(i < 4 ? 2.0944 : i < 9 ? 1.2566 : .8976);
      float out_ = wide*(i > 8 ? 1. : i > 3 ? .62 : i > 0 ? .3 : 0.); vec2 o = vec2(cos(a), sin(a))*out_;   // 正中间一眼，往外三圈 3、5、7 眼：细长的叶子、绳子不会从空当里漏过去，影子边上才不出一排齿。单数，旁边那个像素转半圈正好补在中间
      float gap = q.z*uShadowOn.x + dot(lean, o) - texture2D(uShadowMap, q.xy + o).x*uShadowOn.x;
      if (gap > max(.0004, out_*.17/uShadowOn.z)) { sum += gap; found += 1.; }   // 离得远、又只高出一点点的，影子散不到这里来，不算：弯的墙、起伏的地自己不挡自己。深度按 reach 的 6 倍归一，下面几个数跟着它
    }
    if (found < .5) return 1.;
    r = clamp(sum/found*uShadowOn.z*3., .001, wide);
    sum = 0.;
  }
  for (int i = 0; i < 18; i++) {
    vec2 o = spread_(i, 18., turn)*r;
    sum += 1. - clamp((q.z*uShadowOn.x + dot(lean, o) - texture2D(uShadowMap, q.xy + o).x*uShadowOn.x)*1875. - .75, 0., 1.);   // 刚贴上的地方慢慢变暗，不出黑点
  }
  return sum/18.;
}
/** 和旁边那个像素平均一下 */
float calm(float lit){ return clamp(lit + dFdx(lit)*(.5 - step(.5, fract(gl_FragCoord.x*.5))), 0., 1.); }
`;

const VERTEX = /* glsl */ `
#ifdef USE_INSTANCING
attribute vec4 aPick;
#endif
varying vec3 vWorld; varying vec3 vLocal; varying vec3 vNormalW; varying vec3 vSize; varying vec4 vPick;
#ifdef USE_TINT
attribute vec4 aTint; varying vec4 vTint;
#endif
#ifdef USE_HOME
varying vec3 vHome; varying vec3 vHomeN; varying float vUnit; varying vec3 vOwn; varying vec3 vOwnN;
#endif
#ifdef USE_APART
varying vec3 vApart;
#endif
#ifdef USE_MODEL
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
attribute vec2 uv1;
uniform mat4 uInner;   // 网格自己的坐标换成整个模型的坐标，见 model.ts
varying vec4 vUvs;
#ifdef USE_PAINT
attribute vec4 color; varying vec4 vPaint;
#endif
#endif
void main(){
#ifdef USE_TINT
  vTint = aTint;
#endif
  mat4 place = modelMatrix;
  vPick = vec4(.5);
#ifdef USE_INSTANCING
  place = modelMatrix*instanceMatrix;
  vPick = aPick;
#endif
#ifdef USE_APART
  vApart = fract(vPick.xyz + float(gl_InstanceID)*vec3(.618, .755, .57));
#endif
  vec3 transformed = position, objectNormal = normal;   // 名字照 three，下面两段变形才接得上
#ifdef USE_MODEL
#include <morphnormal_vertex>
#include <morphtarget_vertex>
#include <skinbase_vertex>
#ifdef USE_SKINNING
  place = modelMatrix*bindMatrixInverse*(boneMatX*skinWeight.x + boneMatY*skinWeight.y + boneMatZ*skinWeight.z + boneMatW*skinWeight.w)*bindMatrix;
#endif
#endif
  vSize = vec3(length(place[0].xyz), length(place[1].xyz), length(place[2].xyz));
  vLocal = position;
  vec4 p = place*vec4(transformed, 1.);
  vWorld = p.xyz;
  vNormalW = mat3(place)*(objectNormal/max(vSize*vSize, vec3(1e-8)));
  gl_Position = projectionMatrix*viewMatrix*p;
#ifdef USE_MODEL
  vUvs = vec4(uv, uv1);
#ifdef USE_PAINT
  vPaint = color;
#endif
  // 花纹要粘在模型上，坐标取它没动时的样子
  vec3 inner = vec3(length(uInner[0].xyz), length(uInner[1].xyz), length(uInner[2].xyz));
  vLocal = (uInner*vec4(position, 1.)).xyz;
  vSize /= inner;
#ifdef USE_HOME
  vHome = vOwn = vLocal;
  vHomeN = vOwnN = mat3(uInner)*(normal/max(inner*inner, vec3(1e-12)));
  vUnit = vSize.x;
#endif
#elif defined(USE_HOME)
  mat4 home = mat4(1.);
#ifdef USE_INSTANCING
  home = instanceMatrix;
#endif
  vHome = (home*vec4(position, 1.)).xyz;
  vec3 own = vec3(length(home[0].xyz), length(home[1].xyz), length(home[2].xyz));
  vHomeN = mat3(home)*(normal/max(own*own, vec3(1e-12)));
  vUnit = length(modelMatrix[0].xyz);
  vOwn = position*own; vOwnN = normal/max(own, vec3(1e-6));
#endif
}`;

export type Matter = {
  geometry: THREE.BufferGeometry;
  color: V3;
  roughness?: number;
  metal?: number;
  /**
   * 面上那层反光留几成，不写是 1，和现实里的漆、木、石头一样。粗糙度写到 1，面上也还蒙着一层淡淡的天光，浅色看不出，深色就发灰。
   * 卡纸、石膏、棉布、干土写 0：墨色才沉得下去，影子里也干净。金属别写，它全靠反光
   */
  gloss?: number;
  /** 光渗进去一点再散出来，明暗交界就不是一刀切：纸、布 .3，蜡、皮肤 .5。不写是 0，石膏、漆、木头那样 */
  soft?: number;
  surface?: string;
  /** 没挑材质（只给颜色，surface 里也没取过花纹）时，自动垫一层细节：深浅、颗粒、小坑、磨过的棱，贴得越近越细。不写是 1；玻璃、抛光、纸面设计要干干净净就写 0 */
  detail?: number;
  declare?: string;
  /** 顶点怎么挪：void warp(inout vec3 p, inout vec3 n){…}，p、n 是物体自己的坐标。能读几何体自带的 aBark 这类数据；要用 uTime 或自己的 uniform，在这段开头再声明一遍 */
  warp?: string;
  uniforms?: Record<string, {value: unknown}>;
  /** 薄片（叶子、纸、开口的壳）要传 true，否则背面看不见 */
  thin?: boolean;
  /** 背光时透出来的颜色：纸、叶子、布配 thin，冰、蜡、玉不配。不写就是不透光。要进影子的 casters 和 cover 才对 */
  through?: V3;
  /** 实心的东西多厚就透不过来了，和物体同一个单位 */
  deep?: number;
  /** 这块面是一扇自己画形状的门（road.ts 的 drawn）：surface 里给 door 赋值，1 是看得见另一边，0 是它自己，不写就是整块通透 */
  door?: boolean;
};

/** 只给了颜色，或者 surface 里只画了线、没取过花纹：垫一层默认的细节。hard 是粗糙的那种脾气，有砂粒和深浅；光滑的只有细孔和划痕 */
const plainOf = (input: Matter & {model?: unknown; glass?: boolean}) => !input.model && !input.glass && !input.door && (input.detail ?? 1) > 0 && !/oise|ump\(|uSlope|grooved\(|texture/.test(`${input.surface}${input.declare}`), hardOf = (input: Matter) => (input.roughness ?? 0.6) >= 0.7;

/** 自己写了表面的，也垫一层极细的：远看没有，贴近了才有细孔、细划痕，反光不死板。车间的零件自己已经有了 */
const touch = (input: Matter & {model?: unknown; glass?: boolean}, hard: boolean) => input.model || input.glass || input.door || (input.detail ?? 1) <= 0 || /finer\(/.test(`${input.surface}`) ? '' : /* glsl */ `
      { vec3 up; vec4 b = finer(vOwn*(.8/max(length(uSize*vSize), 1e-5))*vUnit + vApart.xyz*3., normalize(vOwnN), 2, up); float much = uFinish.x*smoothstep(.02, .3, rough);
        albedo *= 1. + much*${hard ? '.16' : '.05'}*b.a; rough += much*${hard ? '.08' : '.09'}*b.a; n = leaned(n, vOwn, up*much*${hard ? '.2' : '.018'}*vUnit); }`;

export function createSolids(stage: Stage, input: Matter & {
  count?: number;
  /** 每个实例固定的四个数，GLSL 里读 vPick。不传就是随机 */
  pick?: (i: number) => number[];
}) {
  const {three, seed} = stage;
  const count = input.count ?? 1;
  const random = seededRandom(seed + count);
  // 每个实例的四个数挂在几何体上。几何体已经给别的一组用过就复制一份，否则这次会按自己的个数改写它，实例多的那组读越界，画面成片发黑
  const geometry = (plainOf(input) && hardOf(input) && !input.warp && !input.surface ? rockFrom(three, input.geometry, count, seed) : undefined) ?? (input.geometry.getAttribute('aPick') ? input.geometry.clone() : input.geometry);
  const picks = Array.from({length: count}, (_, i) => input.pick?.(i) ?? [random(), random(), random(), random()]);
  geometry.setAttribute('aPick', new three.InstancedBufferAttribute(new Float32Array(picks.flat()), 4));
  // 花纹靠这四个数错开。片子拿它存编号、颜色时会撞上：同色的一样，整数的全一样（贴图一格一重复）。撞上了就再按第几个错开
  const alike = !!input.pick && new Set(picks.map(pick => pick.slice(0, 3).map(v => Math.round(v * 7e4) % 1e4).join())).size < count;
  const {material, depth, uniforms} = createMatter(stage, {...input, geometry, alike});
  const mesh = new three.InstancedMesh<THREE.BufferGeometry, THREE.Material>(geometry, material, count);
  mesh.frustumCulled = false;
  mesh.userData.depth = depth;

  const matrix = new three.Matrix4();
  const spin = new three.Quaternion();
  const euler = new three.Euler();
  const position = new three.Vector3();
  const size = new three.Vector3();
  const place = (i: number, at: V3, scale: V3 = [1, 1, 1], rotation: V3 = [0, 0, 0]) => {
    mesh.setMatrixAt(i, matrix.compose(position.set(...at), spin.setFromEuler(euler.set(...rotation)), size.set(...scale)));
  };
  for (let i = 0; i < count; i += 1) place(i, [0, 0, 0]);
  return {
    mesh, uniforms, place,
    /** 摆放完调用一次 */
    commit() { mesh.instanceMatrix.needsUpdate = true; },
    dispose() {
      geometry.dispose();
      material.dispose();
      depth.dispose();
      mesh.dispose();
    },
  };
}
export type Solids = ReturnType<typeof createSolids>;

const LEANED = /* glsl */ `
    vec3 leaned(vec3 n, vec3 p, vec3 up){
      vec3 dx = dFdx(vWorld), dy = dFdy(vWorld), a = cross(dy, n), b = cross(n, dx);
      float det = dot(dx, a);
      vec3 tilt = (dot(up, dFdx(p))*a + dot(up, dFdy(p))*b)*sign(det)/(abs(det) + 1e-12);
      return normalize(n - tilt*inversesqrt(1. + .5*dot(tilt, tilt)));
    }`;

/** 拉丝、车出来的金属：每道细纹是个小圆柱，高光顺着纹路的反方向铺开，直纹是一条，圆纹是一把扇子。surface 里写了 grooved( 才编进去 */
const GROOVED = /* glsl */ `
    vec3 keyWay();
    vec3 grooved(vec3 n, vec3 p, vec3 across, float most, float jitter){
      vec3 dx = dFdx(vWorld), dy = dFdy(vWorld), a = cross(dy, n), b = cross(n, dx);
      vec3 c = (dot(across, dFdx(p))*a + dot(across, dFdy(p))*b)*sign(dot(dx, a));
      c = normalize(c - n*dot(c, n) + 1e-9);
      vec3 h = normalize(cameraPosition - vWorld) + keyWay();
      return normalize(n + c*(clamp(dot(h, c)/max(dot(h, n), .1), -most, most) + jitter));
    }`;

/** 颗粒贴图两种脾气各算一张，全片共用 */
const made = [new WeakMap<object, THREE.Texture>(), new WeakMap<object, THREE.Texture>()] as const, grainOf = (three: Stage['three'], hard: boolean) => { const kept = made[hard ? 1 : 0]; let one = kept.get(three); if (!one) kept.set(three, (one = createGrainTexture(three, 7, hard))); return one; };

/** 实体和模型共用的材质：光、影子、反射和空气都在这里算。平时不用直接叫它，用 createSolids 或 model.ts 的 createModel */
export function createMatter({three, air, noise, slope}: Stage, input: Matter & {model?: Record<string, string>; glass?: boolean; alike?: boolean}) {
  const {geometry} = input;
  const plain = plainOf(input), hard = hardOf(input);
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  // 细节的疏密照个头定。绳、线、围巾、旗这种每帧现算顶点的，这时还全是 0，量不出个头，就不垫。也不等有了形状再量：一帧一个尺寸，花纹会在上面爬
  const size = geometry.boundingBox!.getSize(new three.Vector3()), whole = size.length(), sized = whole > 0 && whole < Infinity;
  if (plain && sized && !input.warp) for (const find of [findEdges, findBends]) find(three, geometry, whole);
  const base = !sized ? '' : !plain ? touch(input, hard) : grain({hard, edge: !!geometry.getAttribute('aEdge'), nook: !!geometry.getAttribute('aNook'), bend: !!geometry.getAttribute('aBend')}), written = `${input.surface}${input.declare}${base}`;
  const own = /finer\(/.test(written);
  const coated = plain && !hard || /\bcoat\b/.test(`${input.surface}`);   // 漆、塑料、橡胶：粗的反光上面还有一道窄的
  const grooves = /grooved\(/.test(`${input.surface}${input.declare}`), gloss = input.gloss === undefined ? '' : '*uFinish.y', {soft} = input;
  const uniforms: Record<string, {value: unknown}> = {
    ...air.uniforms, uNoise: {value: noise}, uSlope: {value: slope}, uGrain: {value: grainOf(three, hard)}, uColor: {value: new three.Vector3(...input.color)},
    uRough: {value: input.roughness ?? 0.6}, uMetal: {value: input.metal ?? 0}, uFinish: {value: new three.Vector3(input.detail ?? 1, input.gloss ?? 1, soft ?? 0)},   // detail、gloss、soft。数字都走参数，写进代码里就要多编一份着色器
    uShadowMap: {value: null as THREE.Texture | null}, uShadowMatrix: {value: new three.Matrix4()}, uShadowOn: {value: new three.Vector3()}, uGround: {value: new three.Vector4(0, 0, 0, -1e6)}, uSunlit: {value: null as THREE.Texture | null},
    ...(input.through ? {uThrough: {value: new three.Vector3(...input.through)}, uDeep: {value: input.deep ?? 0.3}} : {}),
    ...(input.door ? {uDoor: {value: 0}} : {}),
    ...(base ? {uSize: {value: size}} : {}),
    ...input.uniforms,
  };
  /** 几何体自带的顶点数据，aBark 到了着色器里就是 vBark。没有就一个字都不加 */
  const carried = Object.entries(geometry.attributes).filter(([name]) => /^a[A-Z]/.test(name) && name !== 'aPick' && name !== 'aTint')
    .map(([name, {itemSize}]) => ({name, own: `v${name.slice(1)}`, type: itemSize > 1 ? `vec${itemSize}` : 'float'}));
  const vertexShader = carried.length || input.warp ? carried.map(({name, own, type}) => `attribute ${type} ${name}; varying ${type} ${own};\n`).join('') + (input.warp ?? '')
    + VERTEX.replace('void main(){', `void main(){ ${carried.map(({name, own}) => `${own} = ${name};`).join(' ')}`).replace('objectNormal = normal;', input.warp ? '$& warp(transformed, objectNormal);' : '$&') : VERTEX;
  const shared = /* glsl */ `${carried.map(({own, type}) => `varying ${type} ${own};`).join(' ')}
    ${AIR_GLSL}
    #define SLOPE_RANGE ${SLOPE_RANGE.toFixed(1)}
    uniform sampler2D uNoise; uniform sampler2D uSlope; uniform vec3 uColor; uniform float uRough; uniform float uMetal; uniform vec3 uFinish;
    varying vec3 vWorld; varying vec3 vLocal; varying vec3 vNormalW; varying vec3 vSize; varying vec4 vPick; uniform vec4 uGround; uniform sampler2D uSunlit;
    vec3 sides(vec3 n){ vec3 w = max(pow(abs(n), vec3(4.)) - .02, 0.); return w/(w.x + w.y + w.z); }   // 几乎看不到的方向不取，省时间
    float detail(vec3 p){ vec3 dx = dFdx(p), dy = dFdy(p); return .5*log2(max(dot(dx, dx), dot(dy, dy))*65536. + 1e-6); }   // 贴图边长 256
    vec4 threeWays(sampler2D from, vec3 p, vec3 w, float lod){
      vec4 sum = vec4(0.);
      if (w.x > 0.) sum += textureLod(from, p.yz, lod)*w.x;
      if (w.y > 0.) sum += textureLod(from, p.zx, lod)*w.y;
      if (w.z > 0.) sum += textureLod(from, p.xy, lod)*w.z;
      return sum;
    }
${FINE_GLSL}
    /** 贴得近了，贴图的一格要铺开好几个像素，看着就糊。这时拿颗粒接着往细里补，正好接在贴图最细那一级的后面。自己已经叠了颗粒的材质不用每取一次都再补一遍 */
    vec4 noiseOn(vec3 p, vec3 n){
      vec3 w = sides(n), up; float lod = detail(p);
      vec4 sum = threeWays(uNoise, p, w, lod);
      ${own ? '' : 'if (lod < .9) sum += finer(p*3.1, n, 2, up).abba*vec4(.20, .16, .36, 0.)*smoothstep(.9, -.6, lod);'}
      return sum;
    }
    vec3 bumped(vec3 n, vec3 p, float height, vec3 facing){
      vec3 w = sides(facing), up = vec3(0.); float lod = detail(p) + .7;
      if (w.x > 0.) up.yz += (textureLod(uSlope, p.yz, lod).rg - .5)*w.x;
      if (w.y > 0.) up.zx += (textureLod(uSlope, p.zx, lod).rg - .5)*w.y;
      if (w.z > 0.) up.xy += (textureLod(uSlope, p.xy, lod).rg - .5)*w.z;
      ${own ? '' : 'if (lod < .9) { vec3 more; finer(p*3.1, facing, 2, more); up += more*.13*smoothstep(.9, -.6, lod); }'}
      up *= height*SLOPE_RANGE;
      vec3 dx = dFdx(vWorld), dy = dFdy(vWorld), a = cross(dy, n), b = cross(n, dx);
      float det = dot(dx, a);
      vec3 tilt = (dot(up, dFdx(p))*a + dot(up, dFdy(p))*b)*sign(det)/(abs(det) + 1e-12);
      return normalize(n - tilt*inversesqrt(1. + .5*dot(tilt, tilt)));       // 太陡的地方放缓，免得法线翻到背面
    }
    vec3 bumped(vec3 n, vec3 p, float height){ return bumped(n, p, height, n); }${/leaned\(/.test(written) ? LEANED : ''}${grooves ? GROOVED : ''}
    ${DETAIL_GLSL}
    #ifdef USE_TINT
    varying vec4 vTint;   // 几何体带 aTint 时，每个顶点用自己的颜色和粗糙度，做法见 samples/tale/clay.ts。粗糙度加 1 表示金属，加 2 表示发光
    #endif
    #ifdef USE_HOME
    varying vec3 vHome; varying vec3 vHomeN; varying float vUnit;
    #define nHome normalize(gl_FrontFacing ? vHomeN : -vHomeN)
    vec4 homeNoise(float s){ return noiseOn(vHome*s, nHome); }
    vec3 homeBump(vec3 n, float s, float height){ return bumped(n, vHome*s, height*vUnit, nHome); }
    varying vec3 vOwn; varying vec3 vOwnN;
    #ifdef USE_APART
    varying vec3 vApart;   // 光靠 vPick 错不开时才有，见 createSolids
    #else
    #define vApart vPick
    #endif
    vec4 ownNoise(float s){ return noiseOn(vOwn*s + vApart.xyz*7., normalize(vOwnN)); }
    vec3 ownBump(vec3 n, float s, float height){ return bumped(n, vOwn*s + vApart.xyz*7., height*vUnit, normalize(vOwnN)); }
    #endif
    #ifdef USE_THROUGH
    uniform vec3 uThrough; uniform float uDeep;
    #endif
    #ifdef USE_MODEL
    varying vec4 vUvs;
    #ifdef USE_PAINT
    varying vec4 vPaint;
    #endif
    #endif
    ${input.door ? 'uniform float uDoor;' : ''}${base ? 'uniform vec3 uSize;' : ''}${input.declare ?? ''}`;
  const defines: Record<string, string> = {
    ...input.model,
    ...(input.glass ? {USE_GLASS: ''} : {}),
    ...(/vHome|nHome|vUnit|homeNoise|homeBump|vOwn|ownNoise|ownBump/.test(written) ? {USE_HOME: '', ...(input.alike ? {USE_APART: ''} : {})} : {}),
    ...(geometry.getAttribute('aTint') ? {USE_TINT: ''} : {}),
    ...(input.through ? {USE_THROUGH: ''} : {}),
  };
  const start = /* glsl */ `
      vec3 n = normalize(gl_FrontFacing ? vNormalW : -vNormalW);
      vec3 albedo = uColor, glow = vec3(0.);
      float rough = uRough, metal = uMetal;${coated ? ` float coat = ${plain && !hard ? '.45' : '0.'};` : ''}
      #ifdef USE_TINT
      { int kind = int(vTint.a + .01); albedo = vTint.rgb; rough = max(vTint.a - float(kind), 0.); metal = kind == 1 ? 1. : 0.; glow = kind > 1 ? albedo : vec3(0.); }
      #endif
      #ifdef USE_THROUGH
      vec3 through = uThrough; float deep = uDeep;
      #endif${input.door ? '\n      float door = uDoor;' : ''}
      #ifdef USE_MODEL
      float open = 1., alpha = 1.;   // 缝里能见到多少天光；玻璃挡住多少背后的东西
      #endif
      ${input.surface ?? ''}`;
  const cut = input.surface?.includes('discard') ? start : '';
  // 封闭的东西只画朝外的一面，省一半时间；剖开的和薄片要两面都画
  const side = cut || input.thin ? three.DoubleSide : three.FrontSide;
  const material = new three.ShaderMaterial({
    uniforms, defines, side, vertexShader,
    ...(input.glass ? {transparent: true, depthWrite: false, premultipliedAlpha: true} : {}),
    fragmentShader: /* glsl */ `
      ${shared}
      ${SHADOW_GLSL}
      ${GOBO_GLSL}
      ${air.lamps ? LAMP_GLSL : ''}${grooves ? `
      vec3 keyWay(){ ${air.lamps ? 'if (uStudioColor[0].r + uStudioColor[0].g + uStudioColor[0].b > 0.) return normalize(uStudioAt[0].xyz - vWorld); ' : ''}return uSun; }` : ''}
      /** 地面映上来的光。看的是脚下往外一片地：那里有几成被太阳照着，就映上来几成；离地越高看得越宽。
       *  所以屋檐、拱顶底下是暖的，墙脚影子里还是暗的，屋里只有窗下那一块亮时也只有它旁边被映亮 */
      vec3 fromGround(vec3 p, vec3 n){
        float seen = 1.;
        if (uGround.a > -1e5) {
          float high = max(p.y - uGround.a, 0.);
          vec2 at = (uShadowMatrix*vec4(p.x + n.x*high*.7, uGround.a, p.z + n.z*high*.7, 1.)).xy;
          seen = textureLod(uSunlit, at, log2(1. + high*64.*length(vec3(uShadowMatrix[0].x, uShadowMatrix[1].x, uShadowMatrix[2].x)))).r*(uGobo.x > .5 ? 1. - .5*uGobo.z : 1.);
        }
        return (uBounce.x < 0. ? uGround.rgb : uBounce)*(uSunColor*max(uSun.y, 0.)*1.7*seen + skyDown())*(uSkyShade.x >= 0. ? 1. - skyShare(n.y) : .5 - .5*n.y);
      }
      /** 主光进来以后，在物体里走了多远才到这里 */
      float buried(vec3 p){
        if (uShadowOn.x < .5) return 0.;
        vec3 q = (uShadowMatrix*vec4(p, 1.)).xyz;
        float turn = turn_(), sum = 0.;
        ivec2 last = textureSize(uShadowMap, 0) - 1;
        for (int i = 0; i < 6; i++) {   // 影子图的四格之间匀着取。只取一格的话，薄叶子上会照出一块块方格
          vec2 at = (q.xy + spread_(i, 6., turn)*.006)*vec2(last + 1) - .5, f = fract(at); ivec2 c = ivec2(floor(at));
          for (int k = 0; k < 4; k++) { ivec2 o = ivec2(k & 1, k >> 1); vec2 w = mix(1. - f, f, vec2(o)); sum += w.x*w.y*max(q.z - texelFetch(uShadowMap, clamp(c + o, ivec2(0), last), 0).x, 0.); }
        }
        return sum/6./length(vec3(uShadowMatrix[0].z, uShadowMatrix[1].z, uShadowMatrix[2].z));
      }
      void main(){
        gl_FragColor = vec4(0.);   // 先写一笔。surface 里整件 discard 掉时，后面那句会被编译器剪掉，一点颜色都不写的东西 WebGL 不肯画，每帧报错
        ${start}${base}
        { // 单独一层作用域，surface 里的变量名可以随便起
        #ifndef USE_MODEL
        const float open = 1., alpha = 1.;
        #endif
        vec3 view = normalize(cameraPosition - vWorld);
        rough = clamp(rough, .06, 1.);
        vec3 base = mix(vec3(.04), albedo, metal), matte = albedo*(1. - metal)*alpha;
        // 主光：漫射加高光
        vec3 h = normalize(view + uSun);
        float nl = max(dot(n, uSun), 0.), nv = max(dot(n, view), 1e-3), nh = max(dot(n, h), 0.);
        float haze = max(uShadowOn.z, .05); nl *= nl*(1. + haze)/(nl + haze);    // 灯有大小，到了明暗交界的地方是慢慢没的，不是一条硬线。灯越大越软
        float a = rough*rough, a2 = a*a;
        float d = a2/(3.1416*pow(nh*nh*(a2 - 1.) + 1., 2.));
        float v = .5/(nl*sqrt(nv*nv*(1. - a2) + a2) + nv*sqrt(nl*nl*(1. - a2) + a2) + 1e-4);
        vec3 f = base + (1. - base)*pow(1. - max(dot(h, view), 0.), 5.);
        ${coated ? '{ float s = a*.32, s2 = s*s; d = mix(d, s2/(3.1416*pow(nh*nh*(s2 - 1.) + 1., 2.)), coat*(1. - metal)); }   // 那道窄的跟着形状走\n        ' : ''}vec3 face = normalize(gl_FrontFacing ? vNormalW : -vNormalW);   // 影子只看真实的朝向，不看花纹的起伏
        ${soft ? `float wide = mix(nl, max(dot(n, uSun)*.6 + .4, 0.), uFinish.z);\n        ` : ''}float lit = (${soft ? 'wide' : 'nl'} > 0. ? sunlight(vWorld, face) : 0.)*throughGobo(vWorld);
        lit = calm(lit);
        vec3 color = ${soft ? 'uSunColor*lit*(matte*wide*1.7 + nl*min(d*v, 40.)*f*1.7' : 'uSunColor*nl*lit*(matte*1.7 + min(d*v, 40.)*f*1.7'}${gloss});
        float sunny = dot(color, vec3(1.));                    // 太阳直接照到的这一份单独记着，cinema 的接触影只压它
        #ifdef USE_THROUGH
        ${input.thin ? 'float leak = max(-dot(n, uSun), 0.)*calm(dot(face, uSun) < 0. ? sunlight(vWorld, -face) : 0.);' : 'float leak = smoothstep(.3, -.7, dot(n, uSun))*calm(exp(-buried(vWorld)/deep));'}
        color += uSunColor*through*leak*(1. + 1.5*pow(max(-dot(view, uSun), 0.), 4.));   // 正对着光看过去最亮
        #endif
        color += matte*(skyOn(n) + fromGround(vWorld, n))*open;
        // 反射：越粗糙越糊，朝下的方向反射地面
        vec3 bounce = reflect(-view, n);
        vec3 above = mix(skyColor(normalize(vec3(bounce.x, max(bounce.y, 0.), bounce.z))), uHorizon*.7 + uZenith*.9, rough*.8);
        vec3 around = mix(uHorizon*.16 + uZenith*.2, above, smoothstep(-.25 - rough*.5, .15 + rough*.5, bounce.y));
        vec3 shine = base + (max(vec3(1. - rough), base) - base)*pow(1. - nv, 5.);
        color += around*shine*(1. - rough*.35)*1.6*open${gloss} + glow;${air.lamps ? `
        vec3 lampLit, lampGloss, lampBack, lampRoom;
        studioLight(vWorld, n, face, view, rough, base, lampLit, lampGloss, lampBack, lampRoom);
        color += (matte*lampLit + lampGloss${gloss})*1.7 + base*metal*lampRoom*studioRoom(bounce, rough)*open;
        #ifdef USE_THROUGH
        color += through*lampBack;
        #endif` : ''}
        gl_FragColor = vec4(throughAir(color, cameraPosition, vWorld), ${input.door ? '1. - clamp(door, 0., 1.)' : 'uMirror.x > .5 ? 1. : 1.002 + .9*clamp(sunny/max(dot(color, vec3(1.)), 1e-5), 0., 1.)'});
        // 倒影里不该看到镜面以下的东西。放在最后：早丢掉，旁边几格求差就会取到没画过的值
        if (uMirror.x > .5 && vWorld.y < uMirror.y) discard;
        #ifdef USE_GLASS
        alpha = mix(alpha, 1., pow(1. - nv, 5.));                          // 斜着看，玻璃只剩反光
        gl_FragColor = vec4(gl_FragColor.rgb - throughAir(vec3(0.), cameraPosition, vWorld)*(1. - alpha), alpha);   // 背后的东西已经带了空气，别再加一遍
        #endif
        }
      }`,
  });
  // 画影子时换用的材质，只留深度。表面花纹和影子无关，只有剖开的才要照样剖一遍
  const depth = new three.ShaderMaterial({
    uniforms: Object.fromEntries(Object.entries(uniforms).filter(([name]) => name !== 'uShadowMap')),
    defines, side, vertexShader,
    fragmentShader: `${shared}${grooves ? ' vec3 keyWay(){ return uSun; }' : ''} void main(){ gl_FragColor = vec4(1.); ${cut} }`,
  });
  return {material, depth, uniforms};
}

/** 自己和外面套着的每一层都没藏起来 */
const shown = (object: THREE.Object3D | null): boolean => !object || (object.visible && shown(object.parent));

/**
 * 主光的影子。center 和 reach 框住要有影子的范围，框得越小影子越细。
 * 返回的 mesh 要一起放进 objects，它不显示，只负责在画面之前先画影子。
 * away 是朝太阳那边多远以内的东西也投影子，不写是 reach 的三倍；城里的高楼、隔着半间屋的窗离得远，影子也要落进来，就写它有多远。
 * soft 是光源有多大：影子贴着物体的地方清楚，离得越远越散。晴天的太阳 .02，棚里的灯 .06（默认），大柔光箱或阴天 .2；0 是处处一样清楚。
 */
export function createShadow({three, air}: Stage, casters: {mesh: THREE.Mesh<THREE.BufferGeometry, THREE.Material>}[], input: {center: V3; reach: number; away?: number; size?: number; soft?: number}) {
  const pixels = input.size ?? 1536;
  const target = new three.WebGLRenderTarget(pixels, pixels, {depthTexture: new three.DepthTexture(pixels, pixels)});
  const camera = new three.OrthographicCamera(-input.reach, input.reach, input.reach, -input.reach, 0.1, input.reach * 6);
  const matrix = new three.Matrix4();
  const center = new three.Vector3(...input.center);
  const group = new three.Scene();
  const geometry = new three.BufferGeometry();
  geometry.setAttribute('position', new three.BufferAttribute(new Float32Array(9), 3));
  const material = new three.MeshBasicMaterial({colorWrite: false, depthWrite: false});
  const mesh = new three.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1000; // 最先画
  // 地面哪里被太阳照着，糊成很小的一张，fromGround 从这里取：1 是照着，0 是在影子里
  const sunlit = new three.WebGLRenderTarget(64, 64, {depthBuffer: false, generateMipmaps: true, minFilter: three.LinearMipmapLinearFilter});
  const sift = new three.ShaderMaterial({
    uniforms: {uShadowMap: {value: target.depthTexture}, uFloor: {value: new three.Vector3()}, uNear: {value: 0.001}}, depthTest: false, depthWrite: false,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: /* glsl */ `uniform sampler2D uShadowMap; uniform vec3 uFloor; uniform float uNear; varying vec2 vUv;
      void main(){
        float sum = 0.;
        for (int i = 0; i < 49; i++) {
          vec2 p = vUv + (vec2(i%7, i/7) - 3.)/300.;
          sum += step(min(dot(uFloor, vec3(p, 1.)), .999) - uNear, texture2D(uShadowMap, p).x);   // 比地面还远才有东西，或者什么都没有，光就落到了地上
        }
        gl_FragColor = vec4(sum/49.);
      }`,
  });
  const sheet = new three.Mesh(new three.PlaneGeometry(2, 2), sift);
  sheet.frustumCulled = false;
  let fresh = false, away = Math.max(input.away ?? 0, input.reach * 3);
  const deeper = () => (away / input.reach + 3) / 6;   // 影子图看得比平常深几倍
  const covered: THREE.Vector3[] = [];
  mesh.onBeforeRender = renderer => {
    if (fresh) return;
    fresh = true;
    camera.far = away + input.reach * 3;
    camera.updateProjectionMatrix();
    for (const on of covered) on.x = deeper();
    sift.uniforms.uNear!.value = 0.001 / deeper();
    camera.position.copy(air.uniforms.uSun.value).multiplyScalar(away).add(center); // 退得远，范围外朝着太阳那边的高墙也投得进来
    camera.lookAt(center);
    camera.updateMatrixWorld(true);
    matrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(camera.projectionMatrix).multiply(camera.matrixWorldInverse);
    const previous = renderer.getRenderTarget();
    renderer.setRenderTarget(target);
    renderer.clear();
    for (const one of casters) {
      if (!shown(one.mesh) || !one.mesh.userData.depth) continue; // 玻璃没有 depth，不投影子
      const {parent, children, material: normal} = one.mesh;
      one.mesh.material = one.mesh.userData.depth as THREE.Material;
      one.mesh.children = []; // 模型里网格会套着网格，下面的那些轮到自己时再画
      group.children = [one.mesh]; // 临时借来画一遍，不改它原来的父子关系
      const clear = renderer.autoClear;
      renderer.autoClear = false;
      renderer.render(group, camera);
      renderer.autoClear = clear;
      group.children = [];
      one.mesh.parent = parent;
      one.mesh.children = children;
      one.mesh.material = normal;
    }
    if (ground.w > -1e5) {
      const [, a, , , , b, , , , c, , , , d] = matrix.clone().invert().elements as unknown as number[];   // 影子图里的位置换成多高，反过来就是地面在图里有多远
      sift.uniforms.uFloor!.value.set(-a!, -b!, ground.w - d!).divideScalar(Math.min(c!, -0.05 * input.reach * deeper()));
      group.children = [sheet];
      renderer.setRenderTarget(sunlit);
      renderer.render(group, camera);
      group.children = [];
    }
    renderer.setRenderTarget(previous);
  };
  /** 地面映上来是什么颜色、地面多高。cover 里有 floor 才有。映上来的光混着天光，没有地面本身那么艳，所以掺四成灰；最多按半白算，color 写 [1, 1, 1] 当占位的也不会映得过亮 */
  const ground = new three.Vector4(0, 0, 0, -1e6);
  const share = (uniforms: Record<string, {value: unknown}>) => {
    uniforms.uShadowMap!.value = target.depthTexture;
    uniforms.uShadowMatrix!.value = matrix;
    covered.push((uniforms.uShadowOn!.value as THREE.Vector3).set(deeper(), (input.reach * 2) / pixels, input.soft ?? 0.06));
    if (uniforms.uWet) {
      const color = (uniforms.uColor!.value as THREE.Vector3).toArray(), grey = color[0] * 0.21 + color[1] * 0.72 + color[2] * 0.07, most = Math.min(1, 0.5 / grey);
      ground.set(...color.map(v => mix(v, grey, 0.4) * most) as V3, uniforms.uHeight!.value as number);
    }
    if (uniforms.uGround) { uniforms.uGround.value = ground; uniforms.uSunlit!.value = sunlit.texture; }
  };
  return {
    mesh,
    /** 让这些东西接受影子，传 solids 或 floor 的 uniforms */
    cover(...receivers: {uniforms: Record<string, {value: unknown}>}[]) { for (const one of receivers) share(one.uniforms); },
    /** 每帧 update 里调用一次。镜头走得远时传进现在要有影子的地方，范围跟过去，reach 就能一直写得小。世界自己在缩放时（跟着越来越大的东西拍），away 也要跟着换 */
    refresh(at?: V3, far?: number) { fresh = false; if (at) center.set(...at); if (far !== undefined) away = Math.max(far, input.reach * 3); },
    dispose() {
      target.depthTexture?.dispose();
      target.dispose();
      sunlit.dispose();
      sift.dispose();
      sheet.geometry.dispose();
      geometry.dispose();
      material.dispose();
    },
  };
}
