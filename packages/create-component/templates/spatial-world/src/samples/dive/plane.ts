/**
 * 一架三十年代的红色水上飞机：星形发动机、露天座舱、两只浮筒，里面坐着一个裹围巾的飞行员。机头朝 -z，九米长，一个单位一米。
 *
 *   const plane = createPlane(stage);
 *   objects: [plane.group]      plane.solids 交给 createShadow
 *   plane.group.position.set(...at); plane.group.rotation.set(...turn);
 *   plane.update(t, look);      look 是他往哪边看：[左右, 上下]，弧度，往右、往上是正
 *
 * 近看不像玩具，靠四样，换成别的机器也一样：蒙布绷在骨架上，一道道微微鼓起来；铁皮有接缝和铆钉；发动机后面有油烟；漆不是一个颜色，朝上的面晒得发白。
 * 只要其中一样：转成一片虚影的螺旋桨是 disc，迎风抖的围巾是 createScarf，都不依赖别的。
 */
import type * as THREE from 'three';
import {clamp01, curve, hex, mix, scale, type V3} from '../../stage/maths';
import {createSolids, type Matter, type Solids} from '../../stage/solids';
import type {Stage} from '../../stage/types';

const [RED, CREAM, STEEL, DARK, LEATHER] = [hex('#7d1c11'), hex('#c4b896'), hex('#8f9092'), hex('#17171a'), hex('#5b3a24')];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
/** 粗糙度加 1 是金属，加 2 是自己发光，见 solids.ts 的 aTint */
const METAL = 1, LIGHT = 2;

/** 一圈一圈的截面连成一个壳 */
function loft(three: Stage['three'], rings: number, spokes: number, at: (ring: number, angle: number) => V3) {
  const [position, index]: number[][] = [[], []];
  for (let r = 0; r < rings; r += 1) for (let s = 0; s < spokes; s += 1) {
    position.push(...at(r, (s / spokes) * Math.PI * 2));
    if (r) { const [a, b] = [r * spokes + s, r * spokes + ((s + 1) % spokes)]; index.push(a, a - spokes, b, b, a - spokes, b - spokes); }
  }
  const geometry = new three.BufferGeometry();
  geometry.setAttribute('position', new three.Float32BufferAttribute(position, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}
/** 顺着 z 走的身子。rows 是 [z, 半宽, 半高, 中心多高]。square 越小截面越方 */
export function hullOf(three: Stage['three'], rows: [number, number, number, number][], square = 1, rings = 80) {
  const order = rows.map((_, i) => i), of = [0, 1, 2, 3].map(k => curve(order, rows.map(row => row[k]!)));
  const bow = (v: number) => Math.sign(v) * Math.abs(v) ** square;
  return loft(three, rings + 1, 64, (r, a) => { const [z, w, h, y] = of.map(one => one((r / rings) * (rows.length - 1))) as [number, number, number, number]; return [Math.max(0.001, w) * bow(Math.cos(a)), y + Math.max(0.001, h) * bow(Math.sin(a)), z]; });
}
/** 许多小零件拼成一个几何体，每件自己的颜色和粗糙度，一次画完 */
export function createKit(three: Stage['three']) {
  const [position, normal, tint]: number[][] = [[], [], []];
  const [matrix, spin, up, way] = [new three.Matrix4(), new three.Quaternion(), new three.Vector3(0, 1, 0), new three.Vector3()], euler = new three.Euler();
  const add = (shape: THREE.BufferGeometry, color: V3, rough: number) => {
    const flat = (shape.index ? shape.toNonIndexed() : shape).applyMatrix4(matrix);
    position.push(...flat.attributes.position!.array); normal.push(...flat.attributes.normal!.array);
    for (let i = 0; i < flat.attributes.position!.count; i += 1) tint.push(...color, rough);
    flat.dispose(); shape.dispose();
  };
  return {
    put(shape: THREE.BufferGeometry, color: V3, rough: number, at: V3 = [0, 0, 0], turn: V3 = [0, 0, 0], size: V3 = [1, 1, 1]) { matrix.compose(way.set(...at), spin.setFromEuler(euler.set(...turn)), new three.Vector3(...size)); add(shape, color, rough); },
    /** 从 a 到 b 的一根杆。long 大于 1 就顺着前后压成流线型 */
    rod(a: V3, b: V3, radius: number, color: V3, rough: number, long = 1) {
      const d = sub(b, a), tall = Math.hypot(...d);
      spin.setFromUnitVectors(up, way.set(...d).normalize());
      const shape = new three.CylinderGeometry(radius, radius, tall, long > 1 ? 20 : 8, 1);
      matrix.compose(way.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), spin, new three.Vector3(1, 1, long));
      add(shape, color, rough);
    },
    done() {
      const geometry = new three.BufferGeometry();
      for (const [name, list, size] of [['position', position, 3], ['normal', normal, 3], ['aTint', tint, 4]] as const) geometry.setAttribute(name, new three.Float32BufferAttribute(list, size));
      return geometry;
    },
  };
}

/** 漆：朝上的面晒白一点，整体有深有浅；接缝和铆钉 */
const PAINT_GLSL = /* glsl */ `
uniform sampler2D uMark;
void painted(inout vec3 albedo, inout float rough, vec3 n){
  vec4 big = ownNoise(.23), fine = ownNoise(1.9);
  albedo *= .8 + .42*big.g;
  albedo = mix(albedo, albedo*1.12 + .012, smoothstep(.35, .95, normalize(vOwnN).y)*(.35 + .5*big.r));      // 晒白了
  albedo *= 1. - .22*smoothstep(.55, .8, fine.g*.5 + big.b*.5);
  rough = clamp(rough + (fine.b - .5)*.22 + (big.g - .5)*.2, .16, .9);
}
/** 一条缝：x 离缝多远（米） */
float seam(float x){ float f = max(fwidth(x), 1e-4); return 1. - smoothstep(.004, .004 + f*1.4, abs(x)); }
/** 顺着缝的一排铆钉。along 沿着缝，x 离缝多远 */
float rivets(float along, float x){ vec2 q = vec2((fract(along/.055) - .5)*.055, abs(x) - .022); float f = fwidth(along); return (1. - smoothstep(.0055, .0055 + f, length(q)))*(1. - smoothstep(.008, .022, f)); }
/** 机号 */
float mark(vec2 at){ return at.x > 0. && at.x < 1. && at.y > 0. && at.y < 1. ? texture2D(uMark, at).a : 0.; }
`;

function createMark(three: Stage['three'], text: string) {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [512, 384];
  const pen = canvas.getContext('2d')!;
  pen.font = '900 380px "Arial Black", "Helvetica Neue", Arial, sans-serif';
  pen.textAlign = 'center'; pen.textBaseline = 'alphabetic'; pen.fillStyle = '#fff';
  const wide = pen.measureText(text).width;
  pen.translate(256, 330); pen.scale(470 / wide, 1); pen.fillText(text, 0, 0);
  const texture = new three.CanvasTexture(canvas);
  texture.anisotropy = 8;
  return texture;
}

export function createPlane(stage: Stage, number = '27') {
  const {three} = stage;
  const uMark = {value: createMark(three, number)};
  const solids: Solids[] = [];
  const put = (matter: Matter, count = 1) => { const one = createSolids(stage, {...matter, count}); one.commit(); solids.push(one); return one; };
  const paint = {color: RED, roughness: 0.42, declare: PAINT_GLSL, uniforms: {uMark}};
  const cream = `vec3(${CREAM.map(v => v.toFixed(3)).join(', ')})`;

  // ------------------------------------------------------------ 机身：前半截是铁皮，后半截是蒙布
  put({...paint, geometry: hullOf(three, [[-3.42, 0.56, 0.58, 0], [-3.3, 0.6, 0.62, 0], [-2.4, 0.605, 0.66, 0], [-1, 0.565, 0.69, 0.02], [0.4, 0.49, 0.63, 0.06], [1.8, 0.35, 0.47, 0.13], [3.1, 0.2, 0.31, 0.2], [4.2, 0.08, 0.17, 0.27], [4.55, 0.02, 0.07, 0.29]], 0.86),
    surface: /* glsl */ `{
      painted(albedo, rough, n);
      float z = vLocal.z, side = sign(vLocal.x), ang = atan(vLocal.y - .1, abs(vLocal.x)), round_ = ang*.6, skin = smoothstep(-.98, -1., z);
      float mid = mix(.06, .24, smoothstep(.4, 3.6, z)), tight = mix(.56, .2, smoothstep(.4, 4., z));
      // 蒙布绷在一根根长条上
      float k = ang*9.; albedo *= 1. - (1. - skin)*.12*pow(abs(cos(k)), 14.);
      n = leaned(n, vOwn, (1. - skin)*.0085*9.*sign(cos(k))*-sin(k)*vec3(-sin(ang)*side, cos(ang), 0.)/max(length(vec2(vLocal.x, vLocal.y - .1)), .1)*-1.);
      // 铁皮的接缝、铆钉、百叶窗
      float lines = max(max(seam(z + 2.62), seam(z + 1.82)), max(seam(z + .99), skin*max(seam(round_ - .33), seam(round_ + .3))));
      float nails = max(max(rivets(round_, z + 2.62), rivets(round_, z + 1.82)), max(rivets(round_, z + .99), max(rivets(z, round_ - .33), rivets(z, round_ + .3))));
      albedo *= 1. - .55*lines*step(z, -.95); albedo *= 1. - .35*nails*step(z, -.95);
      float louver = step(abs(z + 2.2), .24)*step(abs(round_ - .06), .13)*stripe(z*13., .4); albedo *= 1. - .6*louver;
      // 奶油色的腰线、尾巴上的两道、机号
      float belt = smoothstep(.006, -.006, abs(vLocal.y - mix(.02, .2, smoothstep(-3.4, 4., z))) - .045);
      belt = max(belt*step(z, .62), max(step(abs(z - 2.72), .1), step(abs(z - 3.), .05)));
      vec2 at = vec2(side > 0. ? (2.3 - z)/1.35 : (z - .95)/1.35, (vLocal.y + .2)/.72);
      belt = max(belt, mark(at)*step(.05, abs(vLocal.x)));
      albedo = mix(albedo, ${cream}*(.75 + .35*ownNoise(.5).g), belt);
      // 发动机后面的油烟，顺着风往后拖
      float smoke = smoothstep(-.02, -.4, vLocal.y)*smoothstep(1.6, -3., z)*(.4 + .9*texture2D(uNoise, vec2(z*.08, ang*.9)).g);
      albedo = mix(albedo, vec3(.028, .024, .02), clamp(smoke*.95, 0., .82)); rough = mix(rough, .6, clamp(smoke, 0., 1.));
    }`});

  // ------------------------------------------------------------ 翼：rows 是半边的 [离中间多远, 前缘 z, 弦长, 厚, 多高]
  const panel = (rows: [number, number, number, number, number][], half = false) => {
    const order = rows.map((_, i) => i), smooth = [0, 1, 2, 3, 4].map(k => curve(order, rows.map(row => row[k]!)));
    const fine = Array.from({length: 57}, (_, i) => smooth.map(one => one((i / 56) * (rows.length - 1))) as typeof rows[number]);
    const all = half ? fine : [...fine.slice(1).reverse().map(([x, ...rest]) => [-x, ...rest] as typeof rows[number]), ...fine];
    return loft(three, all.length, 56, (r, a) => {
      const [x, lead, chord, thick, y] = all[r]!, u = (1 - Math.cos(a)) / 2, hump = 2.6 * Math.sqrt(u) * (1 - u) * thick * 0.5;
      return [x, y + (a < Math.PI ? hump : -hump * 0.55), lead + chord * u];
    });
  };
  /** 蒙布绷在一根根翼肋上。across 顺着翼展，every 是隔多远一根 */
  const ribs = (across: 'x' | 'y', every: number, from: string) => `{ float k = vLocal.${across}*${(Math.PI / every).toFixed(3)}, cloth = smoothstep(${from}, ${from} + .05, vLocal.z); albedo *= 1. - .16*cloth*pow(abs(cos(k)), 22.);
      n = leaned(n, vOwn, cloth*.0075*${(Math.PI / every).toFixed(3)}*sign(cos(k))*sin(k)*${across === 'x' ? 'vec3(1., 0., 0.)*sign(vOwnN.y)' : 'vec3(0., 1., 0.)'}); }`;
  const face = 'float x = abs(vLocal.x);';
  put({...paint, geometry: panel([[0, -1.8, 2.35, 0.36, -0.44], [1.2, -1.72, 2.2, 0.31, -0.38], [3.4, -1.42, 1.78, 0.21, -0.13], [4.7, -1.14, 1.36, 0.14, 0.02], [5.3, -0.86, 0.92, 0.08, 0.09], [5.5, -0.5, 0.3, 0.03, 0.12]]),
    surface: /* glsl */ `{ ${face} painted(albedo, rough, n); ${ribs('x', 0.36, '-1.22 + .1*abs(vLocal.x)')}
      float hinge = .2 - .02*x, flap = step(1.7, x)*step(x, 5.);
      albedo *= 1. - .7*max(seam(vLocal.z - hinge)*flap, max(seam(x - 1.7), seam(x - 3.4))*step(hinge, vLocal.z));       // 副翼和襟翼的缝
      albedo *= 1. - .4*rivets(vLocal.x, vLocal.z + 1.25 - .1*x);
      float walk = step(x, 1.05)*step(.5, x)*step(-1.1, vLocal.z)*step(vLocal.z, .3)*step(0., vOwnN.y); albedo = mix(albedo, vec3(.03), walk*.85); rough = mix(rough, .95, walk);   // 上飞机踩的黑胶皮
      float band = step(abs(x - 4.5), .17) + step(abs(x - 4.84), .05);
      band = max(band, step(0., vOwnN.y)*mark(vec2((vLocal.x + 3.75)/1.5, (.28 - vLocal.z)/1.22)));
      albedo = mix(albedo, ${cream}*(.75 + .35*ownNoise(.5).g), clamp(band, 0., 1.));
    }`});
  put({...paint, geometry: panel([[0, 3.3, 1.2, 0.11, 0.33], [1.2, 3.5, 0.95, 0.08, 0.35], [1.75, 3.72, 0.62, 0.05, 0.36], [1.95, 3.98, 0.22, 0.02, 0.36]]), surface: `{ ${face} painted(albedo, rough, n); ${ribs('x', 0.27, '3.35 + .1*abs(vLocal.x)')} albedo *= 1. - .7*seam(vLocal.z - 4.02)*step(.1, x); }`});
  put({...paint, geometry: panel([[0, 2.75, 1.85, 0.12, 0], [0.45, 3.2, 1.42, 0.1, 0], [1.05, 3.62, 1, 0.07, 0], [1.42, 3.9, 0.66, 0.05, 0], [1.6, 4.2, 0.24, 0.02, 0]], true).rotateZ(Math.PI / 2).translate(0, 0.26, 0),
    surface: `{ painted(albedo, rough, n); ${ribs('y', 0.27, '3.7')} albedo *= 1. - .7*seam(vLocal.z - 4.08)*step(.45, vLocal.y); float band = step(abs(vLocal.y - 1.24), .1) + step(abs(vLocal.y - 1.42), .03); albedo = mix(albedo, ${cream}, clamp(band, 0., 1.)); }`});

  // ------------------------------------------------------------ 浮筒：平甲板、折角、尖底，底下有一道台阶，擦着水才离得开
  const sheet = (nu: number, nv: number, at: (u: number, v: number) => V3, flip: boolean) => {
    const [spots, faces]: number[][] = [[], []];
    for (let i = 0; i <= nu; i += 1) for (let j = 0; j <= nv; j += 1) spots.push(...at(i / nu, j / nv));
    for (let i = 0; i < nu; i += 1) for (let j = 0; j < nv; j += 1) { const k = i * (nv + 1) + j, m = k + nv + 1; faces.push(...(flip ? [k, m, k + 1, k + 1, m, m + 1] : [k, k + 1, m, k + 1, m + 1, m])); }
    const geometry = new three.BufferGeometry();
    geometry.setAttribute('position', new three.Float32BufferAttribute(spots, 3));
    geometry.setIndex(faces);
    geometry.computeVertexNormals();
    return geometry;
  };
  const floats = createKit(three);
  const line = (values: number[]) => curve([-3.85, -3.6, -2.8, -1.4, 0, 1.4, 2.6, 3.1], values);
  const [wide, deck, chine, keel] = [line([0.02, 0.17, 0.33, 0.39, 0.38, 0.3, 0.13, 0.03]), line([0.3, 0.36, 0.38, 0.36, 0.33, 0.31, 0.3, 0.3]), line([0.24, 0.12, -0.04, -0.1, -0.1, -0.02, 0.14, 0.22]), line([0.2, 0, -0.24, -0.35, -0.35, -0.2, 0.06, 0.18])];
  const STEP = 0.35, lift = (z: number) => (z > STEP ? 0.1 : 0);
  for (const at of [-1.35, 1.35]) for (const s of [-1, 1]) {
    const x = (z: number, k: number) => at + s * wide(z) * k;
    floats.put(sheet(90, 8, (u, v) => { const z = mix(-3.85, 3.1, u); return [x(z, v * 0.86), deck(z) - 1.85 - 0.05 * v ** 3, z]; }, s > 0), CREAM, 0.55);
    floats.put(sheet(90, 8, (u, v) => { const z = mix(-3.85, 3.1, u); return [x(z, 0.86 + 0.14 * Math.sin(v * 1.57)), mix(deck(z) - 0.05, chine(z), v) - 1.85, z]; }, s > 0), CREAM, 0.45);
    for (const [from, to] of [[-3.85, STEP], [STEP, 3.1]] as const) floats.put(sheet(50, 6, (u, v) => { const z = mix(from, to, u), up = to > STEP ? lift(z + 1e-4) : 0; return [x(z, 1 - v), mix(chine(z), Math.min(keel(z) + up, chine(z)), v ** 1.15) - 1.85, z]; }, s > 0), RED, 0.4);
    floats.put(sheet(1, 6, (u, v) => { const low = keel(STEP), up = mix(low, low + 0.1, u), c = chine(STEP); return [x(STEP, 1 - v), mix(c, up, v ** 1.15) - 1.85, STEP + 0.001]; }, s > 0), DARK, 0.7);
  }
  put({geometry: floats.done(), color: CREAM, declare: PAINT_GLSL, uniforms: {uMark}, surface: /* glsl */ `{
      vec4 g = ownNoise(.4), f = ownNoise(2.3); float z = vLocal.z, y = vLocal.y + 1.85;
      albedo *= .78 + .34*g.g; rough = clamp(rough + (f.b - .5)*.3, .2, .9);
      float cut = 0., nail = 0.; for (int i = 0; i < 6; i++) { float d = z - (-2.9 + 1.02*float(i)); cut = max(cut, seam(d)); nail = max(nail, rivets(y + abs(vLocal.x)*.5, d)); }
      albedo *= 1. - .5*cut; albedo *= 1. - .35*max(nail, rivets(z, y - .27));
      albedo = mix(albedo, albedo*vec3(.42, .4, .34), smoothstep(.02, -.12, y + .06*(g.r - .5))*.5*(.5 + f.g));                 // 水线以下的水渍
      albedo *= 1. - .35*smoothstep(.6, .85, texture2D(uNoise, vec2(z*.9, y*.12)).g)*step(vOwnN.y, .5);                         // 往下淌的水痕
    }`});

  // ------------------------------------------------------------ 小零件：发动机、撑杆、拉线、座舱
  const kit = createKit(three), tube = (r: number, h: number, r2 = r, sides = 24) => new three.CylinderGeometry(r2, r, h, sides);
  const NOSE = -3.72;                                                                                         // 汽缸在这一圈
  kit.put(tube(0.57, 0.02), DARK, 0.8, [0, 0, -3.43], [Math.PI / 2, 0, 0]);                                     // 发动机后面的隔板
  kit.put(new three.LatheGeometry(([[0, -0.44], [0.1, -0.43], [0.16, -0.36], [0.27, -0.24], [0.3, -0.1], [0.3, 0.3]] as const).map(([r, z]) => new three.Vector2(r, z)), 40), STEEL, METAL + 0.42, [0, 0, NOSE], [Math.PI / 2, 0, 0]);
  for (let i = 0; i < 9; i += 1) {
    const a = (i / 9) * Math.PI * 2, out = (r: number, z = NOSE): V3 => [Math.sin(a) * r, Math.cos(a) * r, z], turn: V3 = [0, 0, -a];
    for (let k = 0; k < 10; k += 1) kit.put(tube(0.098 - 0.0012 * k, 0.011, undefined, 22), k > 6 ? hex('#a9a69e') : hex('#4a4744'), METAL + 0.5, out(0.31 + k * 0.03), turn);   // 一片片散热片
    kit.put(tube(0.078, 0.33), hex('#55514d'), METAL + 0.55, out(0.45), turn);
    kit.put(tube(0.07, 0.07, 0.05), hex('#a9a69e'), METAL + 0.35, out(0.63), turn);
    for (const s of [-1, 1]) kit.rod([Math.sin(a + s * 0.13) * 0.29, Math.cos(a + s * 0.13) * 0.29, NOSE - 0.13], [Math.sin(a + s * 0.08) * 0.63, Math.cos(a + s * 0.08) * 0.63, NOSE - 0.09], 0.011, STEEL, METAL + 0.25);
  }
  const collar = new three.LatheGeometry(([[0.735, 0.3], [0.77, 0.2], [0.795, 0], [0.785, -0.2], [0.75, -0.31], [0.715, -0.335], [0.695, -0.3], [0.7, -0.15], [0.715, 0.1], [0.728, 0.29], [0.735, 0.3]] as const).map(([r, z]) => new three.Vector2(r, z)), 80).rotateX(Math.PI / 2);
  put({geometry: collar, thin: true, color: RED, roughness: 0.36, declare: PAINT_GLSL, uniforms: {uMark}, surface: `{ painted(albedo, rough, n); float a = atan(vLocal.y, vLocal.x), inside = step(length(vLocal.xy), .729)*step(-.3, vLocal.z); albedo *= 1. - .6*seam(abs(fract(a/2.0944) - .5)*1.6); albedo = mix(albedo, ${cream}, step(vLocal.z, -.21)*(1. - inside)); albedo = mix(albedo, vec3(.05), inside); }`}).place(0, [0, 0, NOSE]);
  kit.put(new three.TorusGeometry(0.62, 0.05, 12, 60, Math.PI * 1.3), hex('#4b3a30'), METAL + 0.5, [0, 0, -3.47], [0, 0, -Math.PI * 1.15]);          // 排气管绕一圈，从肚子底下出来
  for (const s of [-1, 1]) kit.rod([s * 0.34, -0.55, -3.46], [s * 0.4, -0.68, -2.5], 0.055, hex('#3c2f28'), METAL + 0.55);
  kit.put(hullOf(three, [[-0.24, 0.004, 0.004, 0], [-0.17, 0.09, 0.09, 0], [0, 0.14, 0.14, 0], [0.12, 0.15, 0.15, 0]], 1, 24), STEEL, METAL + 0.2, [0, 0, -4.32]);
  // 撑杆压成流线型，拉线很细
  for (const s of [-1, 1]) {
    const foot = (z: number, x = 1.35): V3 => [s * x, -1.48, z];
    kit.rod(foot(-1.75), [s * 0.42, -0.5, -1.55], 0.032, CREAM, 0.45, 2.4);
    kit.rod(foot(0.75), [s * 0.4, -0.46, 0.35], 0.032, CREAM, 0.45, 2.4);
    kit.rod(foot(-1.75), [s * 1.95, -0.42, -1.05], 0.03, CREAM, 0.45, 2.4);
    kit.rod(foot(0.75), [s * 1.95, -0.4, 0], 0.03, CREAM, 0.45, 2.4);
    kit.rod(foot(-1.6), [s * 0.4, -0.46, 0.3], 0.007, STEEL, METAL + 0.3); kit.rod(foot(0.6), [s * 0.42, -0.5, -1.5], 0.007, STEEL, METAL + 0.3);
    for (const z of [-0.9, 0.2]) kit.rod([s * 0.3, 0.62, z * 0.4 - 0.35], [s * 3.3, 0.02, z - 0.1], 0.006, STEEL, METAL + 0.3);                 // 翼面上的拉线
    for (const z of [-2.9, -0.4, 2]) { kit.put(new three.TorusGeometry(0.05, 0.013, 8, 16, Math.PI), STEEL, METAL + 0.35, [s * 1.35, -1.52, z], [0, Math.PI / 2, 0]); }   // 系缆绳的环
    kit.put(new three.SphereGeometry(0.075, 18, 14), DARK, 0.85, [s * 1.35, -1.58, -3.84]);                                                             // 头上的橡皮
    kit.put(new three.BoxGeometry(0.018, 0.34, 0.24), STEEL, METAL + 0.4, [s * 1.35, -1.76, 3.16]);                                                     // 尾巴上的水舵
    kit.put(new three.SphereGeometry(0.035, 14, 10).scale(1, 1, 2), s > 0 ? [0.1, 1.6, 0.5] : [2.2, 0.12, 0.06], LIGHT + 0.3, [s * 5.42, 0.13, -0.5]);  // 翼尖灯
  }
  kit.rod([-1.35, -1.5, -1.75], [1.35, -1.5, -1.75], 0.026, CREAM, 0.45, 2.2); kit.rod([-1.35, -1.5, 0.75], [1.35, -1.5, 0.75], 0.026, CREAM, 0.45, 2.2);
  kit.rod([-1.35, -1.5, -1.75], [1.35, -1.5, 0.75], 0.006, STEEL, METAL + 0.3); kit.rod([1.35, -1.5, -1.75], [-1.35, -1.5, 0.75], 0.006, STEEL, METAL + 0.3);
  kit.rod([-3.9, -0.12, -1.3], [-3.9, -0.12, -1.85], 0.012, STEEL, METAL + 0.3);                                                                          // 空速管
  // 座舱：一圈皮边，前面三块玻璃，后面一条靠背脊
  kit.put(tube(0.33, 0.05, 0.33, 44), hex('#0c0a09'), 0.95, [0, 0.7, 0.36], [0.05, 0, 0], [1, 1, 1.42]);
  kit.put(new three.TorusGeometry(0.33, 0.026, 14, 56).rotateX(Math.PI / 2), LEATHER, 0.62, [0, 0.72, 0.36], [0.05, 0, 0], [1, 1, 1.42]);
  put({...paint, geometry: hullOf(three, [[0.78, 0.13, 0.17, 0.78], [0.95, 0.15, 0.2, 0.78], [1.5, 0.11, 0.17, 0.69], [2.3, 0.02, 0.06, 0.56]], 0.9, 40), surface: '{ painted(albedo, rough, n); albedo = mix(albedo, vec3(.1, .05, .03), step(vLocal.z, .83)); }'});
  const pane = (from: number, to: number): V3[] => { const at = (a: number, up: number): V3 => [Math.sin(a) * (0.33 - 0.05 * up), 0.7 + 0.31 * up, 0.12 - Math.cos(a) * (0.34 - 0.17 * up)]; return [at(from, 0), at(to, 0), at(to, 1), at(from, 1)]; };
  const panes = [pane(-1.25, -0.42), pane(-0.42, 0.42), pane(0.42, 1.25)], glassy = new three.BufferGeometry();
  glassy.setAttribute('position', new three.Float32BufferAttribute(panes.flatMap(([a, b, c, d]) => [a, b, c, a, c, d].flatMap(p => p!)), 3));
  glassy.computeVertexNormals();
  for (const one of panes) one.forEach((p, i) => kit.rod(p, one[(i + 1) % 4]!, 0.011, STEEL, METAL + 0.3));
  put({geometry: kit.done(), color: STEEL, surface: '{ vec4 g = ownNoise(1.1); albedo *= .72 + .5*g.g; rough = clamp(rough + (ownNoise(4.).b - .5)*.25, .08, 1.); }'});
  const see = (solid: Solids) => { solid.mesh.material.transparent = true; solid.mesh.material.depthWrite = false; solid.mesh.renderOrder = 3; return solid; };
  const glass = see(createSolids(stage, {geometry: glassy, thin: true, door: true, color: hex('#8fb0b8'), roughness: 0.08, surface: 'door = .72 - .5*pow(1. - abs(dot(n, normalize(cameraPosition - vWorld))), 3.); albedo *= .4;'}));
  glass.commit();

  // ------------------------------------------------------------ 飞行员：皮夹克、毛领子、皮帽、风镜
  const body = createKit(three), ball = (r: number) => new three.SphereGeometry(r, 28, 20), jacket = hex('#3d2415'), fur = hex('#a8946c');
  body.put(new three.LatheGeometry(([[0.19, 0], [0.2, 0.12], [0.215, 0.24], [0.2, 0.33], [0.13, 0.4], [0.07, 0.43]] as const).map(([r, y]) => new three.Vector2(r, y)), 36), jacket, 0.5, [0, 0.54, 0.46], [0.1, 0, 0], [1.12, 1, 0.72]);
  for (const s of [-1, 1]) {
    body.put(ball(0.085), jacket, 0.5, [s * 0.215, 0.85, 0.47]);
    body.rod([s * 0.225, 0.85, 0.46], [s * 0.25, 0.63, 0.32], 0.062, jacket, 0.5); body.rod([s * 0.25, 0.63, 0.32], [s * 0.07, 0.62, 0.1], 0.05, jacket, 0.5);
    body.put(ball(0.045), hex('#2d1d13'), 0.55, [s * 0.05, 0.64, 0.07]);
    body.rod([s * 0.1, 0.94, 0.53], [s * 0.12, 0.62, 0.3], 0.012, hex('#b9a27a'), 0.8);                                             // 肩带
  }
  body.put(new three.TorusGeometry(0.095, 0.045, 14, 40).rotateX(Math.PI / 2), fur, 0.98, [0, 0.96, 0.47], [0.12, 0, 0], [1.05, 1, 0.95]);
  put({geometry: body.done(), color: jacket, surface: '{ vec4 g = ownNoise(3.1), f = ownNoise(11.); albedo *= .62 + .55*g.g + .3*(f.b - .5); n = ownBump(ownBump(n, 2.7, .018), 15., .0025); rough = clamp(rough + (g.r - .5)*.3, .25, 1.); }'});
  const headKit = createKit(three), skin = hex('#b87d58'), cap = hex('#4a2b18');                                                       // 脖子根在原点，脸朝 -z
  headKit.put(tube(0.052, 0.12), skin, 0.6, [0, 0.03, 0.01]);
  headKit.put(ball(0.1), skin, 0.55, [0, 0.155, -0.006], [0, 0, 0], [0.86, 1.16, 1]);
  headKit.put(ball(0.05), skin, 0.55, [0, 0.077, -0.055], [0, 0, 0], [0.95, 0.7, 0.9]);                                                 // 下巴
  headKit.put(new three.ConeGeometry(0.018, 0.045, 14), skin, 0.55, [0, 0.142, -0.108], [0.35, 0, 0], [1, 1, 1.2]);
  headKit.put(ball(0.02), hex('#8a4f3a'), 0.55, [0, 0.098, -0.092], [0, 0, 0], [1.2, 0.28, 0.6]);
  headKit.put(new three.SphereGeometry(0.108, 40, 26, 0, Math.PI * 2, 0, Math.PI * 0.62), cap, 0.5, [0, 0.165, 0.012], [0.42, 0, 0], [0.9, 1.1, 1.02]);
  headKit.put(new three.TorusGeometry(0.098, 0.006, 8, 48).rotateY(Math.PI / 2), hex('#2b180d'), 0.7, [0, 0.17, 0.012], [0, 0, 0], [1, 1.12, 1.04]);  // 帽子中间那道缝
  for (const s of [-1, 1]) {
    headKit.put(tube(0.032, 0.028, 0.028), cap, 0.5, [s * 0.094, 0.13, 0.012], [0, 0, s * -Math.PI / 2]);                               // 耳罩
    headKit.rod([s * 0.088, 0.11, -0.005], [s * 0.02, 0.055, -0.07], 0.008, cap, 0.55);                                                  // 下巴带
    headKit.put(new three.TorusGeometry(0.033, 0.0085, 10, 30), hex('#8b8478'), METAL + 0.3, [s * 0.04, 0.178, -0.098], [0, s * -0.3, 0], [1.12, 0.92, 1]);
    headKit.put(ball(0.032), hex('#1d2a2c'), METAL + 0.08, [s * 0.04, 0.178, -0.09], [0, s * -0.3, 0], [1.1, 0.9, 0.35]);
  }
  headKit.put(new three.TorusGeometry(0.099, 0.011, 8, 50).rotateX(Math.PI / 2), hex('#1b1310'), 0.7, [0, 0.183, 0.006], [-0.03, 0, 0], [0.93, 1.6, 1.04]);
  const head = put({geometry: headKit.done(), color: skin, surface: '{ vec4 g = ownNoise(4.3); albedo *= .82 + .36*g.g; if (vTint.r < .12) n = ownBump(n, 17., .002); }'});

  // ------------------------------------------------------------ 螺旋桨：转起来是三片虚影，不是三块停在那里的板子
  const uSpin = {value: 0};
  const disc = see(createSolids(stage, {geometry: new three.CircleGeometry(1.42, 96), thin: true, door: true, color: hex('#2c2018'), roughness: 0.4, uniforms: {uSpin}, declare: 'uniform float uSpin;', surface: /* glsl */ `{
      float r = length(vLocal.xy), a = fract((atan(vLocal.y, vLocal.x) - uSpin)/2.0944), wide = .16/max(r, .2);
      float blade = smoothstep(0., .1 + wide*.3, a)*smoothstep(.42 + wide, .2, a);
      albedo = mix(albedo, vec3(.72, .5, .08), smoothstep(1.2, 1.22, r)); albedo *= .8 + .5*blade;
      door = 1. - (.05 + .42*blade)*smoothstep(.1, .2, r)*smoothstep(1.42, 1.38, r);
    }`}));
  disc.place(0, [0, 0, -4.36]); disc.commit();

  const scarf = createScarf(stage, [0.03, 0.98, 0.56]);
  solids.push(scarf.solid);
  const group = new three.Group();
  for (const one of [...solids, glass, disc]) group.add(one.mesh);
  return {
    group, solids,
    update(t: number, look: [number, number] = [0, 0]) {
      uSpin.value = -t * 38;
      head.place(0, [0, 0.95, 0.46], [1.12, 1.12, 1.12], [look[1] + 0.02 * Math.sin(t * 7), -look[0], 0.02 * Math.sin(t * 5.3)]);
      head.commit();
      scarf.update(t);
    },
    dispose() { for (const one of [...solids, glass, disc]) one.dispose(); uMark.value.dispose(); },
  };
}

/** 迎风抖的围巾：两条尾巴，一条长一条短。从 root 往 +z 飘 */
export function createScarf(stage: Stage, root: V3, color: V3 = hex('#e4d9bd')) {
  const {three} = stage, [LONG, ACROSS] = [54, 6], TAILS = [[1.75, 0], [1.15, 2.4]] as const;
  const geometry = new three.BufferGeometry(), index: number[] = [], spots = new three.Float32BufferAttribute(new Float32Array(TAILS.length * (LONG + 1) * (ACROSS + 1) * 3), 3);
  TAILS.forEach((_, k) => { for (let i = 0; i < LONG; i += 1) for (let j = 0; j < ACROSS; j += 1) { const a = k * (LONG + 1) * (ACROSS + 1) + i * (ACROSS + 1) + j, b = a + ACROSS + 1; index.push(a, b, a + 1, b, b + 1, a + 1); } });
  geometry.setAttribute('position', spots); geometry.setIndex(index);
  geometry.setAttribute('aAlong', new three.Float32BufferAttribute(TAILS.flatMap(([length]) => Array.from({length: (LONG + 1) * (ACROSS + 1)}, (_, n) => [Math.floor(n / (ACROSS + 1)) / LONG * length, (n % (ACROSS + 1)) / ACROSS, length]).flat()), 3));
  const solid = createSolids(stage, {geometry, thin: true, color, roughness: 0.95, through: scale(color, 0.45), surface: '{ float end = vAlong.z - vAlong.x; albedo *= .86 + .14*sin(vAlong.x*900.)*sin(vAlong.y*150.)*fadeDetail(vAlong.x*140.); albedo = mix(albedo, vec3(.3, .05, .03), step(abs(end - .16), .025) + step(abs(end - .24), .012)); if (end < .07 && fract(vAlong.y*13.) > .45 + .4*end/.07) discard; }'});   // 尾巴上两道红，末了是穗子
  solid.commit();
  return {
    solid,
    update(t: number) {
      TAILS.forEach(([length, phase], k) => {
        // 一道波顺着布往后跑，越往后甩得越开；布还会拧
        const at = (s: number): V3 => { const free = clamp01(s / 0.5), w = s * 6.2 - t * 21 + phase; return [root[0] + 0.05 * k + s * (0.1 - 0.24 * k) + free * (0.045 + 0.07 * s) * Math.sin(w * 0.8 + 1), root[1] + 0.02 - 0.03 * k + 0.13 * s + free * (0.035 + 0.075 * s) * Math.sin(w), root[2] + s]; };
        for (let i = 0; i <= LONG; i += 1) {
          const s = (i / LONG) * length, p = at(s), twist = 0.35 + k * 0.5 + clamp01(s) * 0.9 * Math.sin(s * 3.4 - t * 12 + phase), half = 0.085 * (0.55 + 0.45 * clamp01(s / 0.3));
          for (let j = 0; j <= ACROSS; j += 1) {
            const v = (j / ACROSS) * 2 - 1, curl = 0.035 * Math.sin(v * 3.2 + s * 9 - t * 17 + phase) * clamp01(s / 0.3);
            spots.setXYZ((k * (LONG + 1) + i) * (ACROSS + 1) + j, p[0] + Math.cos(twist) * v * half - Math.sin(twist) * curl, p[1] + Math.sin(twist) * v * half + Math.cos(twist) * curl, p[2]);
          }
        }
      });
      spots.needsUpdate = true;
      geometry.computeVertexNormals();
    },
  };
}
