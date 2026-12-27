/**
 * 图纸和实景互相变：桌上一张地图，从一点往外，等高线立起来长成山，海水漫过纸面，画上去的船站起来开走；反过来，实景一收又落回桌上。
 *
 *   const chart = createChart(stage, {landAt, sheet: [2200, 1560], every: 20, ground: `…岩石和草地…`});   // landAt(x, z) 是真实高度，海里是负数
 *   // 场景里别的东西：没变真的时候是纸和墨，ink 是这里落了多少墨
 *   createSolids(stage, {…, uniforms: chart.uniforms, declare: CHART_GLSL, surface: `…; inked(albedo, rough, ink, grownAt(vWorld.xz).y);`});
 *   // 桌子和桌上的东西：图变真了就不在了
 *   createSolids(stage, {…, uniforms: chart.uniforms, declare: CHART_GLSL, surface: `if (cleared(albedo, vWorld)) discard;`});
 *   // update
 *   chart.update({at: [x, z], reach});                    // 从哪一点变起，铺到多远。reach 从 0 涨到几万就是长成实景，缩回来就是收回纸上
 *   chart.stand(group, swell.ride(track, 60, t), up);     // 画在纸上的东西站起来：up 是 0 时躺在纸上的一张剪影，1 是真的
 *
 * 一开始就按真实大小搭，一个单位一米，桌子反过来放大：图宽 1.1 米、画 2200 米，桌上的东西就装进一个放大 2000 倍的 Group。
 * 这样镜头从桌上推到船边是一口气，海、云、影子都不用换。海面照常放在 y = 0，纸在它上面 chart.level，浪高不要超过它。
 *
 * 好看在哪：
 *   先立起来，再上颜色，中间有半秒是一座纸做的山，最好看。两步的先后已经写在里面，reach 走慢一点就看得见。
 *   镜头离看着的那一点有多远，按倍数走才匀：Math.exp(curve(时刻, 距离.map(Math.log))(t))。reach 也是。
 *   地平线进画面之前，reach 要先超过桌子的两倍，不然远处还是桌面。光跟着 reach 从屋里的灯换成外面的天。
 *   收回来不用收干净：留一百多米，纸上就还有一汪活的海。
 * 换成别的：沙盘就把 ground 写成沙子、不写等高线（every 给很大的数）；蓝图上长出楼，楼用 stand 或者从 0 长高，landAt 返回 0。
 * 多花多少：1080p 新的游戏显卡，图、海、云、船和两千多棵树一共 4 毫秒一帧，正在变的那两秒 8 毫秒。
 * 不合适：纸要折、要撕、要卷，用 paper.ts。
 */
import type * as THREE from 'three';
import {clamp01, ease, mix, type V3} from './maths';
import {createSolids} from './solids';
import type {Stage} from './types';

/** grownAt 返回两个数：x 是立起来多少，y 是颜色变真多少。边是歪的，不是一个圆 */
export const CHART_GLSL = /* glsl */ `
uniform vec3 uSpread; uniform vec3 uSheet;
vec2 grownAt(vec2 p){
  vec2 q = p - uSpread.xy; float far = length(q); q /= max(far, 1e-3);
  float k = far*(1. + .08*sin(5.*q.x + 2.*q.y) + .08*sin(3.*q.y - 4.*q.x + 1.))/max(uSpread.z, 1e-3);
  return vec2(1. - smoothstep(.5, 1., k), 1. - smoothstep(.36, .62, k));
}
void inked(inout vec3 albedo, inout float rough, float ink, float real){
  albedo = mix(mix(vec3(.60, .53, .40), vec3(.045, .036, .032), ink), albedo, real); rough = mix(.95, rough, real);
}
/** 桌上的东西在这一点还在不在。纸底下的桌面从来不画，纸沉下去露出来的就是海 */
bool cleared(inout vec3 albedo, vec3 p){
  float grown = grownAt(p.xz).x; albedo *= 1. - .9*smoothstep(.05, .5, grown);
  return grown > .5 || (p.y < uSheet.z && all(lessThan(abs(p.xz), uSheet.xy)));
}
`;

/** 印在纸上的那张图。MM 是图上一毫米合多少米，foot 是一个像素盖住多少米 */
const PRINT_GLSL = /* glsl */ `
uniform sampler2D uDigits;
float lineAt(float off, float w, float foot){ return (1. - smoothstep(w*.5 - foot*.5, w*.5 + foot*.5, off))*min(1., w/foot); }
float ruled(float x, float every, float w, float foot){ return lineAt(abs(fract(x/every - .5) - .5)*every, w, foot); }
float hash2(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233)))*43758.5453); }
vec3 printed(vec2 p, float h, vec2 slope, float foot, inout vec3 n){
  vec2 u = p/MM; vec4 f1 = texture2D(uNoise, u/31.), f2 = texture2D(uNoise, u.yx/7.), big = texture2D(uNoise, u/900.), mid = texture2D(uNoise, u.yx/260. + .3);
  vec3 c = vec3(.56, .485, .35)*(.93 + .10*(f1.b - .5) + .10*(f2.b - .5) + .22*(big.r - .5));
  c = mix(c, vec3(.47, .34, .19), smoothstep(.58, .9, mid.r*.6 + big.g*.5)*.4);                              // 旧纸的黄斑
  float steep = max(length(slope), .04), land = smoothstep(-.6, .6, h/steep/MM);
  vec3 wash = mix(vec3(.93, .93, .74), vec3(.86, .69, .47), smoothstep(0., TOP*.7, h));
  wash *= 1. - .34*clamp(dot(slope, vec2(.7, .7)), -.6, 1.);                                                 // 左上来光，山的背面淡淡一层影
  c *= mix(mix(vec3(.36, .68, .80), vec3(.66, .88, .92), smoothstep(0., EVERY*1.2, -h)), wash, land);         // 近岸的水染得深
  float ink = lineAt(abs(h)/steep, 1.5*MM, foot);
  if (h > EVERY*.4) ink = max(ink, max(lineAt(abs(fract(h/EVERY - .5) - .5)*EVERY/steep, .7*MM, foot)*.9, lineAt(abs(fract(h/EVERY/5. - .5) - .5)*EVERY*5./steep, 1.5*MM, foot)));
  if (h < 0.) for (int i = 1; i < 5; i++) ink = max(ink, lineAt(abs(h + EVERY*.045*float(i*i))/steep, .5*MM, foot)*(.9 - .15*float(i)));   // 沿岸一圈圈的水纹线
  vec2 edge = abs(u) - HALF; float out_ = max(edge.x, edge.y);                                                // 0 是图框，往外是白边
  if (out_ < 0.) ink = max(ink, (1. - land*.6)*max(ruled(u.x, 100., .4, foot/MM), ruled(u.y, 100., .4, foot/MM))*.5);
  // 罗盘和它的方位线，只画在水上
  vec2 q = u - ROSE; float r = length(q), turn = atan(q.x, -q.y)/6.28318;
  if (ROSED && out_ < 0.) {
    float ray = abs(fract(turn*16. + .5) - .5)/16.*6.28318*r;
    ink = max(ink, (1. - land)*lineAt(ray, .35, foot/MM)*.5*step(34., r));
    float point = abs(fract(turn*8. + .5) - .5)*2., tip = mix(20., 33., step(.5, fract(floor(turn*8. + .5)*.5 + .25)));
    float star = tip*(1. - point)/(1. + 2.2*point), half_ = step(.5, fract(turn*8. + .5));
    if (r < star) { c *= mix(vec3(1.), vec3(.12, .10, .10), half_*.9); ink = max(ink, lineAt(star - r, .7, foot/MM)); }
    ink = max(ink, max(lineAt(abs(r - 36.), .5, foot/MM), lineAt(abs(r - 39.), .25, foot/MM))*.9);
  }
  // 水深
  vec2 cell = u/38., id = floor(cell); float pick = hash2(id);
  if (h < -EVERY*.12 && pick > .3 && out_ < -8. && (!ROSED || r > 48.)) {
    vec2 at = (fract(cell) - .5 - (vec2(hash2(id + 3.1), hash2(id + 7.7)) - .5)*.4)*38./vec2(9., 9.);
    if (abs(at.x) < .5 && abs(at.y) < .5) {
      float deep = clamp(floor(-h/DEEP), 1., 63.); vec2 slot = vec2(mod(deep, 8.), floor(deep/8.));
      ink = max(ink, textureGrad(uDigits, (slot + vec2(at.x, -at.y) + .5)/8., dFdx(u)/72., dFdy(u)/72.).r*.8);
    }
  }
  if (out_ > 0.) {
    c = vec3(.56, .485, .35)*(.93 + .10*(f1.b - .5) + .22*(big.r - .5));
    float along = edge.x > edge.y ? u.y : u.x;
    ink = max(max(lineAt(abs(out_ - .4), .5, foot/MM), lineAt(abs(out_ - 7.), 1., foot/MM)), step(1.8, out_)*step(out_, 4.6)*step(.5, fract(along/100. + .25)));
    ink = max(ink, max(lineAt(abs(out_ - 1.8), .25, foot/MM), lineAt(abs(out_ - 4.6), .25, foot/MM)));
    if (out_ > 8.) ink = 0.;
  }
  c = mix(c, mix(vec3(.05, .115, .16), vec3(.06, .038, .026), max(land, step(0., out_))), clamp(ink, 0., 1.)*(.80 + .2*f2.g));
  // 折过的痕：每一折轻轻往两边斜，折线磨白了
  vec2 fold = abs(fract(p/FOLD) - .5)*2., side = sign(fract(p/FOLD) - .5)*(mod(floor(p/FOLD), 2.)*2. - 1.);
  vec2 off = (1. - fold)*FOLD*.5/MM; float worn = exp(-off.x*off.x/1.6) + exp(-off.y*off.y/1.6);
  c = mix(c, vec3(.72, .65, .52), min(worn, 1.)*(.25 + .5*f1.g));
  n = normalize(n + vec3(side.x*.035, 0., side.y*.03) + vec3((f1.b - .5)*.06, 0., (f2.b - .5)*.06));
  return c;
}
`;

const number = (x: number) => (Number.isInteger(x) ? `${x}.` : x.toFixed(4));
const vec = (...v: number[]) => `vec${v.length}(${v.map(number).join(', ')})`;

export function createChart(stage: Stage, {landAt, sheet: [wide, deep], every, ground, rose}: {
  landAt: (x: number, z: number) => number;
  /** 图画了多大一块地方，米。中心在原点 */
  sheet: [wide: number, deep: number];
  /** 等高线隔几米一条 */
  every: number;
  /** 变真以后地面的样子，写法和 createSolids 的 surface 一样，vLand 是这里多高 */
  ground: string;
  /** 罗盘画在哪，要在水上 */
  rose?: [x: number, z: number];
}) {
  const {three} = stage;
  const [columns, rows] = [Math.round(270 * Math.sqrt(wide / deep)), Math.round(270 * Math.sqrt(deep / wide))];
  const [cellX, cellZ, mm] = [wide / (columns - 1), deep / (rows - 1), wide / 1100];
  const level = 1.6 * mm, count = columns * rows;
  const land = new Float32Array(count), rest = new Float32Array(count);
  const [spots, normals, slopes] = [new three.Float32BufferAttribute(count * 3, 3), new three.Float32BufferAttribute(count * 3, 3), new three.Float32BufferAttribute(count * 3, 3)];
  let [top, bottom] = [1, -1];
  for (let j = 0; j < rows; j += 1) for (let i = 0; i < columns; i += 1) {
    const [x, z, k] = [i * cellX - wide / 2, j * cellZ - deep / 2, j * columns + i], h = landAt(x, z);
    land[k] = h;
    [top, bottom] = [Math.max(top, h), Math.min(bottom, h)];
    rest[k] = level + mm * 11 * (Math.abs(x * z) / (wide * deep / 4)) ** 9;               // 四个角微微翘着
    spots.setXYZ(k, x, 0, z);
    slopes.setXYZ(k, h, (landAt(x + cellX, z) - landAt(x - cellX, z)) / (2 * cellX), (landAt(x, z + cellZ) - landAt(x, z - cellZ)) / (2 * cellZ));
  }
  const index: number[] = [];
  for (let j = 1; j < rows; j += 1) for (let i = 1; i < columns; i += 1) { const k = j * columns + i; index.push(k, k - columns, k - 1, k - 1, k - columns, k - columns - 1); }
  const geometry = new three.BufferGeometry();
  geometry.setIndex(index);
  geometry.setAttribute('position', spots);
  geometry.setAttribute('normal', normals);
  geometry.setAttribute('aLand', slopes);

  const uniforms = {uSpread: {value: new three.Vector3()}, uSheet: {value: new three.Vector3(wide / 2 - mm * 2, deep / 2 - mm * 2, level * 1.02)}};
  const unit = Math.max(1, Math.ceil(-bottom / 63)), digits = createDigits(three, unit);
  const solid = createSolids(stage, {
    geometry, color: [0.3, 0.3, 0.3], roughness: 0.95, uniforms: {...uniforms, uDigits: {value: digits}},
    declare: `${CHART_GLSL}
      const float MM = ${number(mm)}, EVERY = ${number(every)}, TOP = ${number(top)}, DEEP = ${number(unit)}; const bool ROSED = ${rose !== undefined};
      const vec2 HALF = ${vec(wide / mm / 2 - 34, deep / mm / 2 - 34)}, FOLD = ${vec(wide / 4, deep / 2)}, ROSE = ${vec(...(rose ?? [0, 0]).map(v => v / mm))};
      ${PRINT_GLSL}`,
    surface: /* glsl */ `
      float real = grownAt(vWorld.xz + (texture2D(uNoise, vWorld.xz/MM/90.).gr - .5)*uSpread.z*.09).y; vec3 flat_ = n, sheet = vec3(0.); float vHigh = vLand.x;
      if (real < 1.) {
        sheet = printed(vWorld.xz, vLand.x, vLand.yz, max(length(vec2(length(dFdx(vWorld.xz)), length(dFdy(vWorld.xz))))*.7, 1e-4), flat_);
        if (vLand.x < 0.) sheet *= 1. - .5*smoothstep(0., .05, grownAt(vWorld.xz + (texture2D(uNoise, vWorld.xz/MM/45.).gr - .5)*uSpread.z*.12).x);      // 水先洇进纸里一圈
      }
      if (real > 0.) { ${ground} }
      albedo = mix(sheet, albedo, real); rough = mix(.95, rough, real); n = normalize(mix(flat_, n, real));`,
  });
  solid.place(0, [0, 0, 0]);
  solid.commit();

  /** 和 GLSL 里的 grownAt 一样 */
  const grownAt = (x: number, z: number, {at, reach}: Spread) => {
    const [dx, dz] = [x - at[0], z - at[1]], far = Math.hypot(dx, dz), rough = far / Math.max(reach, 1e-3);
    if (rough > 1.2) return {up: 0, real: 0};
    if (rough < 0.3) return {up: 1, real: 1};
    const [c, s] = [dx / far, dz / far], k = rough * (1 + 0.08 * Math.sin(5 * c + 2 * s) + 0.08 * Math.sin(3 * s - 4 * c + 1));
    return {up: 1 - ease(0.5, 1, k), real: 1 - ease(0.36, 0.62, k)};
  };
  const [spin, tilt, forward] = [new three.Quaternion(), new three.Quaternion(), new three.Vector3(0, 0, 1)];
  let settled = '';
  return {
    mesh: solid.mesh, uniforms, level, grownAt,
    update(spread: Spread) {
      const {at, reach} = spread;
      uniforms.uSpread.value.set(at[0], at[1], reach);
      const now = reach <= 0 ? '纸' : reach > (Math.hypot(wide, deep) / 2 + Math.hypot(...at)) * 3.4 ? '实景' : '';
      if (now && now === settled) return;                                                  // 全是纸、全是实景的时候形状不变，不用再算
      settled = now;
      const y = spots.array;
      for (let k = 0; k < count; k += 1) { const {up} = grownAt(y[k * 3]!, y[k * 3 + 2]!, spread); y[k * 3 + 1] = mix(rest[k]!, land[k]!, up); }
      for (let j = 0; j < rows; j += 1) for (let i = 0; i < columns; i += 1) {
        const k = j * columns + i, [w, e] = [i ? k - 1 : k, i < columns - 1 ? k + 1 : k], [a, b] = [j ? k - columns : k, j < rows - 1 ? k + columns : k];
        const [sx, sz] = [(y[e * 3 + 1]! - y[w * 3 + 1]!) / ((e - w) * cellX), (y[b * 3 + 1]! - y[a * 3 + 1]!) / (((b - a) / columns) * cellZ)], l = 1 / Math.sqrt(1 + sx * sx + sz * sz);
        normals.setXYZ(k, -sx * l, l, -sz * l);
      }
      spots.needsUpdate = true;
      normals.needsUpdate = true;
    },
    /** 船、楼这类东西：躺在纸上是一张薄剪影，绕着底边翻起来，边翻边长厚。group 里头朝 -z、向上 +y 建模 */
    stand(group: THREE.Object3D, {at, turn = [0, 0, 0]}: {at: V3; turn?: V3}, up: number) {
      const rise = clamp01(up);
      group.position.set(at[0], mix(level * 1.3, at[1], rise), at[2]);
      group.quaternion.copy(spin.setFromEuler(new three.Euler(...turn))).multiply(tilt.setFromAxisAngle(forward, (1 - rise) * Math.PI / 2));
      group.scale.set(mix(0.015, 1, rise * rise), 1, 1);
    },
    dispose() { solid.dispose(); digits.dispose(); },
  };
}
export type Spread = {/** 从哪一点变起 */ at: [x: number, z: number]; /** 铺到多远，米 */ reach: number};

/** 水深的数字，8×8 格，第几格就是几个 unit 米 */
function createDigits(three: typeof THREE, unit: number) {
  const size = 512, cell = size / 8;
  const pen = new OffscreenCanvas(size, size).getContext('2d', {willReadFrequently: true})!;
  pen.fillStyle = '#fff';
  pen.font = `italic ${cell * 0.62}px "Noto Serif CJK SC","Times New Roman",serif`;
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  for (let i = 0; i < 64; i += 1) pen.fillText(String(i * unit), (i % 8 + 0.5) * cell, (Math.floor(i / 8) + 0.5) * cell);
  const pixels = pen.getImageData(0, 0, size, size).data, ink = new Uint8Array(size * size);
  // 画布第一行在上，贴图第一行在下，所以倒着放：第 0 格在贴图最下面一行
  for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) {
    const row = Math.floor(y / cell);
    ink[(row * cell + (cell - 1 - (y % cell))) * size + x] = pixels[(y * size + x) * 4 + 3]!;
  }
  const texture = new three.DataTexture(ink, size, size, three.RedFormat);
  texture.unpackAlignment = 1;
  texture.magFilter = three.LinearFilter;
  texture.minFilter = three.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}
