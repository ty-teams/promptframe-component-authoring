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
 * 现成的两个函数，石头、金属、土都靠它们才不像塑料：
 *   vec4 g = noiseOn(vWorld*.4, n);                         // 从三个方向取噪声，侧面不会拉丝
 *   n = bumped(n, vWorld*.4, .2);                           // 让 g.g 有真的起伏，坐标和上一行一致，.2 是最高和最低差多少
 * 自己写的格子、条纹、窗户：用 stripe(x, 宽) 和 fadeDetail(p)，远看才不闪（见 air.ts）。
 * 装在会缩放、会转的 Group 里（见 zoom.ts），vWorld 会一直变，花纹要改用 Group 自己的坐标才贴得住：
 *   vHome、nHome 是这套坐标里的位置和朝向；homeNoise(4.) 和 homeBump(n, 4., .02) 就是上面两个函数，坐标取 vHome*4.
 *   vSize 也会跟着缩放，除以 vUnit 才是 Group 里的大小
 */
import type * as THREE from 'three';
import {AIR_GLSL, DETAIL_GLSL, SLOPE_RANGE} from './air';
import {seededRandom} from './maths';
import type {Stage, V3} from './types';

export const SHADOW_GLSL = /* glsl */ `
uniform sampler2D uShadowMap; uniform mat4 uShadowMatrix; uniform vec2 uShadowOn;
/** 主光照得到多少。uShadowOn.x 是有没有影子，.y 是贴图一格多大 */
float sunlight(vec3 p, vec3 n){
  if (uShadowOn.x < .5) return 1.;
  vec4 q = uShadowMatrix*vec4(p + n*uShadowOn.y*2.2, 1.);
  if (any(lessThan(q.xyz, vec3(.002))) || any(greaterThan(q.xyz, vec3(.998)))) return 1.;
  float turn = fract(52.9829189*fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))))*6.2832, sum = 0.;
  for (int i = 0; i < 10; i++) {
    float a = turn + float(i)*2.4, r = sqrt((float(i) + .5)/10.)*.0022;
    sum += step(q.z - .0012, texture2D(uShadowMap, q.xy + vec2(cos(a), sin(a))*r).x);
  }
  return sum/10.;
}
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
varying vec3 vHome; varying vec3 vHomeN; varying float vUnit;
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
  vSize = vec3(length(place[0].xyz), length(place[1].xyz), length(place[2].xyz));
  vLocal = position;
  vec4 p = place*vec4(position, 1.);
  vWorld = p.xyz;
  vNormalW = mat3(place)*(normal/max(vSize*vSize, vec3(1e-8)));
  gl_Position = projectionMatrix*viewMatrix*p;
#ifdef USE_HOME
  mat4 home = mat4(1.);
#ifdef USE_INSTANCING
  home = instanceMatrix;
#endif
  vHome = (home*vec4(position, 1.)).xyz;
  vec3 own = vec3(length(home[0].xyz), length(home[1].xyz), length(home[2].xyz));
  vHomeN = mat3(home)*(normal/max(own*own, vec3(1e-12)));
  vUnit = length(modelMatrix[0].xyz);
#endif
}`;

export function createSolids({three, air, noise, slope, seed}: Stage, input: {
  geometry: THREE.BufferGeometry;
  count?: number;
  color: V3;
  roughness?: number;
  metal?: number;
  surface?: string;
  declare?: string;
  uniforms?: Record<string, {value: unknown}>;
  /** 薄片（叶子、纸、开口的壳）要传 true，否则背面看不见 */
  thin?: boolean;
  /** 每个实例固定的四个数，GLSL 里读 vPick。不传就是随机 */
  pick?: (i: number) => number[];
}) {
  const count = input.count ?? 1;
  const random = seededRandom(seed + count);
  const geometry = input.geometry;
  geometry.setAttribute('aPick', new three.InstancedBufferAttribute(
    new Float32Array(Array.from({length: count}, (_, i) => input.pick?.(i) ?? [random(), random(), random(), random()]).flat()), 4));
  const uniforms: Record<string, {value: unknown}> = {
    ...air.uniforms, uNoise: {value: noise}, uSlope: {value: slope}, uColor: {value: new three.Vector3(...input.color)},
    uRough: {value: input.roughness ?? 0.6}, uMetal: {value: input.metal ?? 0},
    uShadowMap: {value: null as THREE.Texture | null}, uShadowMatrix: {value: new three.Matrix4()}, uShadowOn: {value: new three.Vector2()},
    ...input.uniforms,
  };
  const shared = /* glsl */ `
    ${AIR_GLSL}
    #define SLOPE_RANGE ${SLOPE_RANGE.toFixed(1)}
    uniform sampler2D uNoise; uniform sampler2D uSlope; uniform vec3 uColor; uniform float uRough; uniform float uMetal;
    varying vec3 vWorld; varying vec3 vLocal; varying vec3 vNormalW; varying vec3 vSize; varying vec4 vPick;
    vec3 sides(vec3 n){ vec3 w = max(pow(abs(n), vec3(4.)) - .02, 0.); return w/(w.x + w.y + w.z); }   // 几乎看不到的方向不取，省时间
    float detail(vec3 p){ vec3 dx = dFdx(p), dy = dFdy(p); return .5*log2(max(dot(dx, dx), dot(dy, dy))*65536. + 1e-6); }   // 贴图边长 256
    vec4 noiseOn(vec3 p, vec3 n){
      vec3 w = sides(n); float lod = detail(p);
      vec4 sum = vec4(0.);
      if (w.x > 0.) sum += textureLod(uNoise, p.yz, lod)*w.x;
      if (w.y > 0.) sum += textureLod(uNoise, p.zx, lod)*w.y;
      if (w.z > 0.) sum += textureLod(uNoise, p.xy, lod)*w.z;
      return sum;
    }
    vec3 bumped(vec3 n, vec3 p, float height, vec3 facing){
      vec3 w = sides(facing), up = vec3(0.); float lod = detail(p) + .7;
      if (w.x > 0.) up.yz += (textureLod(uSlope, p.yz, lod).rg - .5)*w.x;
      if (w.y > 0.) up.zx += (textureLod(uSlope, p.zx, lod).rg - .5)*w.y;
      if (w.z > 0.) up.xy += (textureLod(uSlope, p.xy, lod).rg - .5)*w.z;
      up *= height*SLOPE_RANGE;
      vec3 dx = dFdx(vWorld), dy = dFdy(vWorld), a = cross(dy, n), b = cross(n, dx);
      float det = dot(dx, a);
      vec3 tilt = (dot(up, dFdx(p))*a + dot(up, dFdy(p))*b)*sign(det)/(abs(det) + 1e-12);
      return normalize(n - tilt*inversesqrt(1. + .5*dot(tilt, tilt)));       // 太陡的地方放缓，免得法线翻到背面
    }
    vec3 bumped(vec3 n, vec3 p, float height){ return bumped(n, p, height, n); }
    ${DETAIL_GLSL}
    #ifdef USE_TINT
    varying vec4 vTint;   // 几何体带 aTint 时，每个顶点用自己的颜色和粗糙度，做法见 samples/tale/clay.ts。粗糙度加 1 表示金属，加 2 表示发光
    #endif
    #ifdef USE_HOME
    varying vec3 vHome; varying vec3 vHomeN; varying float vUnit;
    #define nHome normalize(gl_FrontFacing ? vHomeN : -vHomeN)
    vec4 homeNoise(float s){ return noiseOn(vHome*s, nHome); }
    vec3 homeBump(vec3 n, float s, float height){ return bumped(n, vHome*s, height*vUnit, nHome); }
    #endif
    ${input.declare ?? ''}`;
  const defines: Record<string, string> = {
    ...(/vHome|nHome|vUnit|homeNoise|homeBump/.test(`${input.surface}${input.declare}`) ? {USE_HOME: ''} : {}),
    ...(geometry.getAttribute('aTint') ? {USE_TINT: ''} : {}),
  };
  const start = /* glsl */ `
      vec3 n = normalize(gl_FrontFacing ? vNormalW : -vNormalW);
      vec3 albedo = uColor, glow = vec3(0.);
      float rough = uRough, metal = uMetal;
      #ifdef USE_TINT
      albedo = vTint.rgb; rough = fract(vTint.a); metal = step(1., vTint.a)*step(vTint.a, 2.); glow = albedo*step(2., vTint.a);
      #endif
      ${input.surface ?? ''}`;
  const cut = input.surface?.includes('discard') ? start : '';
  // 封闭的东西只画朝外的一面，省一半时间；剖开的和薄片要两面都画
  const side = cut || input.thin ? three.DoubleSide : three.FrontSide;
  const material = new three.ShaderMaterial({
    uniforms, defines, side, vertexShader: VERTEX,
    fragmentShader: /* glsl */ `
      ${shared}
      ${SHADOW_GLSL}
      void main(){
        if (uMirror.x > .5 && vWorld.y < uMirror.y) discard;   // 倒影里不该看到镜面以下的东西
        ${start}
        { // 单独一层作用域，surface 里的变量名可以随便起
        vec3 view = normalize(cameraPosition - vWorld);
        rough = clamp(rough, .06, 1.);
        vec3 base = mix(vec3(.04), albedo, metal), matte = albedo*(1. - metal);
        // 主光：漫射加高光
        vec3 h = normalize(view + uSun);
        float nl = max(dot(n, uSun), 0.), nv = max(dot(n, view), 1e-3), nh = max(dot(n, h), 0.);
        float a = rough*rough, a2 = a*a;
        float d = a2/(3.1416*pow(nh*nh*(a2 - 1.) + 1., 2.));
        float v = .5/(nl*sqrt(nv*nv*(1. - a2) + a2) + nv*sqrt(nl*nl*(1. - a2) + a2) + 1e-4);
        vec3 f = base + (1. - base)*pow(1. - max(dot(h, view), 0.), 5.);
        float lit = nl > 0. ? sunlight(vWorld, n) : 0.;
        vec3 color = uSunColor*nl*lit*(matte*1.7 + min(d*v, 40.)*f*1.7);
        // 天光从上方来，周围的暖光从侧面擦过
        vec3 sunSide = normalize(vec3(uSun.x, .12, uSun.z));
        color += matte*((uZenith*4.2 + uHorizon*.9)*(.42 + .58*n.y) + (uHorizon*.55 + uGlow*.3)*max(dot(n, sunSide)*.7 + .3, 0.));
        // 反射：越粗糙越糊，朝下的方向反射地面
        vec3 bounce = reflect(-view, n);
        vec3 above = mix(skyColor(normalize(vec3(bounce.x, max(bounce.y, 0.), bounce.z))), uHorizon*.7 + uZenith*.9, rough*.8);
        vec3 around = mix(uHorizon*.16 + uZenith*.2, above, smoothstep(-.25 - rough*.5, .15 + rough*.5, bounce.y));
        vec3 shine = base + (max(vec3(1. - rough), base) - base)*pow(1. - nv, 5.);
        color += around*shine*(1. - rough*.35)*1.6 + glow;
        gl_FragColor = vec4(throughAir(color, cameraPosition, vWorld), 1.);
        }
      }`,
  });
  // 画影子时换用的材质，只留深度。表面花纹和影子无关，只有剖开的才要照样剖一遍
  const depth = new three.ShaderMaterial({
    uniforms: Object.fromEntries(Object.entries(uniforms).filter(([name]) => name !== 'uShadowMap')),
    defines, side, vertexShader: VERTEX,
    fragmentShader: `${shared} void main(){ ${cut} gl_FragColor = vec4(1.); }`,
  });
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

/**
 * 主光的影子。center 和 reach 框住要有影子的范围，框得越小影子越细。
 * 返回的 mesh 要一起放进 objects，它不显示，只负责在画面之前先画影子。
 */
export function createShadow({three, air}: Stage, casters: Solids[], input: {center: V3; reach: number; size?: number}) {
  const pixels = input.size ?? 1536;
  const target = new three.WebGLRenderTarget(pixels, pixels, {depthTexture: new three.DepthTexture(pixels, pixels)});
  const camera = new three.OrthographicCamera(-input.reach, input.reach, input.reach, -input.reach, 0.1, input.reach * 4);
  const matrix = new three.Matrix4();
  const center = new three.Vector3(...input.center);
  const group = new three.Scene();
  const geometry = new three.BufferGeometry();
  geometry.setAttribute('position', new three.BufferAttribute(new Float32Array(9), 3));
  const material = new three.MeshBasicMaterial({colorWrite: false, depthWrite: false});
  const mesh = new three.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1000; // 最先画
  let fresh = false;
  mesh.onBeforeRender = renderer => {
    if (fresh) return;
    fresh = true;
    camera.position.copy(air.uniforms.uSun.value).multiplyScalar(input.reach * 2).add(center);
    camera.lookAt(center);
    camera.updateMatrixWorld(true);
    matrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(camera.projectionMatrix).multiply(camera.matrixWorldInverse);
    const previous = renderer.getRenderTarget();
    renderer.setRenderTarget(target);
    renderer.clear();
    for (const one of casters) {
      if (!one.mesh.visible) continue;
      const parent = one.mesh.parent;
      const normal = one.mesh.material;
      one.mesh.material = one.mesh.userData.depth as THREE.Material;
      group.children = [one.mesh]; // 临时借来画一遍，不改它原来的父子关系
      const clear = renderer.autoClear;
      renderer.autoClear = false;
      renderer.render(group, camera);
      renderer.autoClear = clear;
      group.children = [];
      one.mesh.parent = parent;
      one.mesh.material = normal;
    }
    renderer.setRenderTarget(previous);
  };
  const share = (uniforms: Record<string, {value: unknown}>) => {
    uniforms.uShadowMap!.value = target.depthTexture;
    uniforms.uShadowMatrix!.value = matrix;
    (uniforms.uShadowOn!.value as THREE.Vector2).set(1, (input.reach * 2) / pixels);
  };
  return {
    mesh,
    /** 让这些东西接受影子，传 solids 或 floor 的 uniforms */
    cover(...receivers: {uniforms: Record<string, {value: unknown}>}[]) { for (const one of receivers) share(one.uniforms); },
    /** 每帧 update 里调用一次 */
    refresh() { fresh = false; },
    dispose() {
      target.depthTexture?.dispose();
      target.dispose();
      geometry.dispose();
      material.dispose();
    },
  };
}
