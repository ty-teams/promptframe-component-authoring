/**
 * 灯：桌面、书房、金库、夜里的戏靠它。近处亮远处暗，影子软硬跟着灯面大小走，光滑的东西照得出灯面。
 * 在 createPath 里像 lightAt 那样写，最多四盏，前两盏有影子（主灯写第一个）：
 *
 *   lampsAt: t => [
 *     {at: [-1.6, 2.2, 1], aim: [0, 0, 0], color: [1, .72, .45], power: 7, size: .35, beam: 70},   // 台灯
 *     {at: [2.5, 1.5, -2], aim: [0, .3, 0], color: [.4, .55, 1], power: 2, size: 1.2},              // 窗外的冷光
 *   ],
 *
 *   at 灯在哪，aim 照向哪一点，不写就是四面都照（马灯、蜡烛、篝火），影子只往下投，四周两三米；color 是线性颜色；power 多亮：1 就是一个单位远处和白色主光一样亮，远一倍暗到四分之一
 *   size 灯面多宽，越大影子越软、倒影越大；beam 光束张角（度），不写是 100
 *
 * 实体、模型、角色、手、地面、纸、水自动吃到灯，影子也自动算，不用 createShadow。云烟（billow）不吃灯。
 * lightAt 照写：夜里把 sunColor、zenith、horizon、glow 压得很暗，不写就是全黑只剩灯。
 * 亮东西映到旁边的颜色跟着 grade.contact 走，写 0 就没有。自己会发光的灯罩用 surface 里的 glow。
 */
import type * as THREE from 'three';
import type {Lamp, Path, Volume} from './types';

const SHADOWED = 2;
const PIXELS = 1024;

export function createLamps(three: typeof THREE) {
  const four = () => Array.from({length: 4}, () => new three.Vector4());
  const at = four();
  const aim = four();
  const color = four();
  const lens = Array.from({length: SHADOWED}, () => new three.Vector4());
  const matrix = Array.from({length: SHADOWED}, () => new three.Matrix4());
  const targets = Array.from({length: SHADOWED}, () => new three.WebGLRenderTarget(PIXELS, PIXELS, {depthTexture: new three.DepthTexture(PIXELS, PIXELS)}));
  const cameras = Array.from({length: SHADOWED}, () => new three.PerspectiveCamera(90, 1, 0.05, 40));
  const uniforms = {
    uStudioAt: {value: at}, uStudioAim: {value: aim}, uStudioColor: {value: color},
    uStudioLens: {value: lens}, uStudioMatrix: {value: matrix},
    uStudioShadow0: {value: targets[0]!.depthTexture}, uStudioShadow1: {value: targets[1]!.depthTexture},
  };

  const group = new three.Scene();
  const geometry = new three.BufferGeometry();
  geometry.setAttribute('position', new three.BufferAttribute(new Float32Array(9), 3));
  const material = new three.MeshBasicMaterial({colorWrite: false, depthWrite: false});
  const mesh = new three.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1000;
  let fresh = false;
  mesh.onBeforeRender = (renderer, scene) => {
    if (fresh) return;
    fresh = true;
    const casters: THREE.Mesh[] = [];
    scene.traverseVisible(object => { if ((object as THREE.Mesh).isMesh && object.userData.depth) casters.push(object as THREE.Mesh); });
    const previous = renderer.getRenderTarget();
    const clear = renderer.autoClear;
    renderer.autoClear = false;
    const lent = casters.map(one => ({one, children: one.children, own: one.material}));
    for (const {one} of lent) { one.material = one.userData.depth as THREE.Material; one.children = []; }
    group.children = casters;   // 临时借来画一遍，不改它们原来的父子关系。一起画，草分成几十块也只算一趟
    for (let i = 0; i < SHADOWED; i += 1) {
      if (lens[i]!.x <= 0) continue;
      renderer.setRenderTarget(targets[i]!);
      renderer.clear();
      renderer.render(group, cameras[i]!);
    }
    group.children = [];
    for (const {one, children, own} of lent) { one.children = children; one.material = own; }
    renderer.autoClear = clear;
    renderer.setRenderTarget(previous);
  };

  const from = new three.Vector3();
  const to = new three.Vector3();
  const way = new three.Vector3();
  return {
    uniforms, mesh,
    /** 每帧调用一次 */
    set(lamps: Lamp[]) {
      fresh = false;
      for (let i = 0; i < 4; i += 1) {
        const lamp = lamps[i];
        if (i < SHADOWED) lens[i]!.set(0, 0, 0, 0);
        if (!lamp || !(lamp.power > 0)) {
          color[i]!.set(0, 0, 0, 0);
          continue;
        }
        const round = !lamp.aim; // 四面都照：影子图从灯往正下方看，张到 150 度，够盖住脚边两三米
        from.set(...lamp.at);
        if (lamp.aim) to.set(...lamp.aim); else to.copy(from).y -= 1;
        way.subVectors(to, from);
        const far = way.length();
        if (far < 1e-4) way.set(0, -1, 0);
        way.normalize();
        const beam = Math.min(160, Math.max(5, lamp.beam ?? 100));
        const half = (beam * Math.PI) / 360;
        at[i]!.set(...lamp.at, Math.max(lamp.size, 0.005) / 2);
        aim[i]!.set(way.x, way.y, way.z, Math.cos(half));
        color[i]!.set(lamp.color[0] * lamp.power, lamp.color[1] * lamp.power, lamp.color[2] * lamp.power, Math.cos(half * 0.65));
        if (round) { aim[i]!.w = -3; color[i]!.w = -2; }
        if (i >= SHADOWED) continue;
        const camera = cameras[i]!;
        const pixels = round ? PIXELS * 2 : PIXELS;
        if (targets[i]!.width !== pixels) targets[i]!.setSize(pixels, pixels);
        camera.fov = round ? 150 : Math.min(140, beam);
        camera.near = round ? 0.03 : Math.max(0.02, far * 0.08);
        camera.far = round ? 12 : far * 4 + 4;
        camera.position.copy(from);
        camera.up.set(0, Math.abs(way.y) > 0.99 ? 0 : 1, Math.abs(way.y) > 0.99 ? -1 : 0);
        camera.lookAt(from.x + way.x, from.y + way.y, from.z + way.z);
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld(true);
        matrix[i]!.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(camera.projectionMatrix).multiply(camera.matrixWorldInverse);
        lens[i]!.set(camera.near, camera.far, 2 * Math.tan((camera.fov * Math.PI) / 360), 1 / pixels);
      }
    },
    dispose() {
      for (const target of targets) { target.depthTexture?.dispose(); target.dispose(); }
      geometry.dispose();
      material.dispose();
    },
  };
}

/** 所有零件共用的灯光公式。只有写了 lampsAt 的片子才会编进着色器 */
export const LAMP_GLSL = /* glsl */ `
uniform vec4 uStudioAt[4];      // 位置，灯面半径
uniform vec4 uStudioAim[4];     // 朝向，光束外沿的余弦
uniform vec4 uStudioColor[4];   // 颜色乘亮度，光束里圈的余弦
uniform vec4 uStudioLens[2];    // 影子机位：近、远、张开多少、贴图一格
uniform mat4 uStudioMatrix[2];
uniform sampler2D uStudioShadow0; uniform sampler2D uStudioShadow1;
float studioDepth(sampler2D map, vec2 uv, vec4 lens){ float d = texture2D(map, uv).x; return lens.x*lens.y/max(lens.y - d*(lens.y - lens.x), 1e-5); }
vec2 studioSpread(float i, float n, float turn){ float a = turn + i*2.39996; return vec2(cos(a), sin(a))*sqrt((i + .5)/n); }
/** 这盏灯照得到多少：先看挡在前面的东西离得多远，再决定影子边缘多宽 */
float studioShadow(sampler2D map, mat4 M, vec4 lens, float radius, vec3 p){
  if (lens.x <= 0.) return 1.;
  vec4 q = M*vec4(p, 1.);
  if (q.w <= 0.) return 1.;
  vec3 c = q.xyz/q.w;
  if (any(lessThan(c, vec3(0.))) || any(greaterThan(c, vec3(1.)))) return 1.;
  float z = q.w, texel = lens.z*lens.w, bias = z*(.003 + texel*1.5);
  float turn = fract(52.9829189*fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))))*6.2832;
  float wide = clamp(radius*2./(lens.z*z), lens.w*3., .07), sum = 0., found = 0.;
  for (int i = 0; i < 8; i++) {
    float a = turn + float(i)*2.39996;                    // 正中间一定看一眼，越往里越密：手指、细杆这样的东西，随机看八眼会全落空，影子里就漏出一颗颗亮点
    float blocker = studioDepth(map, c.xy + vec2(cos(a), sin(a))*wide*float(i)/7., lens);
    if (blocker < z - bias) { sum += blocker; found += 1.; }
  }
  if (found < .5) return 1.;
  float blocker = sum/found;
  float edge = clamp(radius*2.*(z - blocker)/max(blocker, 1e-3)/(lens.z*z), lens.w*1.2, wide), lit = 0.;
  for (int i = 0; i < 16; i++) lit += step(z - bias, studioDepth(map, c.xy + studioSpread(float(i), 16., turn)*edge, lens));
  return lit/16.;
}
/**
 * p、n 是这一点的位置和法线（花纹起伏算在内），face 是几何本来的朝向，view 指向眼睛。
 * lit 是照到的光（乘底色用），gloss 是灯面的高光，back 是从背面照来的光，room 是四周被灯照亮了多少（金属拿它当可以反射的东西）。
 */
void studioLight(vec3 p, vec3 n, vec3 face, vec3 view, float rough, vec3 base, out vec3 lit, out vec3 gloss, out vec3 back, out vec3 room){
  lit = vec3(0.); gloss = vec3(0.); back = vec3(0.); room = vec3(0.);
  vec3 mirror = reflect(-view, n);
  float nv = max(dot(n, view), 1e-3), a = max(rough*rough, .004), a2 = a*a;
  for (int i = 0; i < 4; i++) {
    vec4 power = uStudioColor[i];
    if (power.r + power.g + power.b <= 0.) continue;
    float radius = uStudioAt[i].w;
    vec3 way = uStudioAt[i].xyz - p;
    float far = max(length(way), 1e-4);
    vec3 l = way/far;
    float cone = smoothstep(uStudioAim[i].w, max(power.w, uStudioAim[i].w + 1e-4), dot(-l, uStudioAim[i].xyz));
    vec3 reach = power.rgb/(far*far + radius*radius + 1e-4);
    room += reach*(.35 + .65*cone);
    if (cone <= 0.) continue;
    float wrap = clamp(radius/far*.5, 0., .35);
    float nl = clamp((dot(n, l) + wrap)/(1. + wrap), 0., 1.), behind = max(-dot(n, l), 0.);
    float shade = 1.;
    if (i < 2 && (nl > 0. || behind > 0.)) {
      vec3 from = p + (dot(face, l) < 0. ? -face : face)*uStudioLens[i == 0 ? 0 : 1].z*uStudioLens[i == 0 ? 0 : 1].w*far*2.;
      shade = i == 0 ? studioShadow(uStudioShadow0, uStudioMatrix[0], uStudioLens[0], radius, from)
        : studioShadow(uStudioShadow1, uStudioMatrix[1], uStudioLens[1], radius, from);
    }
    vec3 light = reach*cone*shade;
    lit += light*nl;
    back += light*behind;
    // 灯面是一个圆盘那么大：高光取圆盘上离反射方向最近的那一点，再按灯面大小摊薄
    vec3 toward = dot(way, mirror)*mirror - way;
    vec3 near = way + toward*clamp(radius/max(length(toward), 1e-4), 0., 1.);
    vec3 s = near/max(length(near), 1e-4), h = (view + s)/max(length(view + s), 1e-4);
    float ns = max(dot(n, s), 0.), nh = max(dot(n, h), 0.);
    float wider = clamp(a + radius/(2.*far), a, 1.);
    float d = a2/(3.1416*pow(max(nh*nh*(a2 - 1.) + 1., 1e-5), 2.))*a2/(wider*wider);
    float v = .5/(ns*sqrt(max(nv*nv*(1. - a2) + a2, 0.)) + nv*sqrt(max(ns*ns*(1. - a2) + a2, 0.)) + 1e-4);
    vec3 f = base + (1. - base)*pow(max(1. - dot(h, view), 0.), 5.);
    gloss += light*ns*min(d*v, 60.)*f;
  }
}
/** 灯下的屋子：上亮下暗，两道竖着的柔光条。只给金属照，越粗糙越糊 */
vec3 studioRoom(vec3 d, float rough){
  float a = atan(d.x, d.z + 1e-5), up = smoothstep(-.5, .1, d.y), soft = 1. + 3.*rough;
  float strips = (.9*exp(-pow((a + .85)/(.34*soft), 2.)) + .5*exp(-pow((a - 1.15)/(.22*soft), 2.)))/soft;
  return vec3(.08 + .3*smoothstep(-.3, .8, d.y) + strips*up);
}
`;

/** 夜里的潮气被灯照亮的那一团光晕，越靠近灯越亮，被东西挡住的那段不算。写在 cinema 的 extras 里：volume: lampHaze(.05) */
export const lampHaze = <P extends Path>(thick = 0.05): Volume<P> => {
  const at = new Float32Array(16), color = new Float32Array(12);
  return {
    uniforms: {uHazeAt: {value: at}, uHazeColor: {value: color}},
    update(path, t) {
      const lamps = path.lampsAt?.(t) ?? [];
      for (let i = 0; i < 4; i += 1) {
        const lamp = lamps[i], power = (lamp?.power ?? 0) * thick;
        at.set(lamp ? [...lamp.at, lamp.size / 2] : [0, 0, 0, 1], i * 4);
        color.set(lamp ? lamp.color.map(c => c * power) : [0, 0, 0], i * 3);
      }
      return lamps.length > 0;
    },
    glsl: /* glsl */ `
      uniform vec4 uHazeAt[4]; uniform vec3 uHazeColor[4];
      vec4 marchVolume(vec3 eye, vec3 ray, float stop, float jitter){
        vec3 sum = vec3(0.);
        for (int i = 0; i < 4; i++) {
          vec3 to = uHazeAt[i].xyz - eye; float b = dot(to, ray), c = sqrt(max(dot(to, to) - b*b, 0.) + uHazeAt[i].w*uHazeAt[i].w + 1e-4);   // 离灯最近时有多近
          sum += uHazeColor[i]*(atan((stop - b)/c) + atan(b/c))/c;
        }
        return vec4(sum, 1.);
      }`,
  };
};
