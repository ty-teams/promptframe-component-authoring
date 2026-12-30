/**
 * 开阔的海：贴着浪尖看、升到几千米往下看，是同一片。船放进去会跟着浪起伏，身后自己拖出航迹。一个单位是一米，海面在 y = 0。
 *
 *   const swell = createSwell({height: 1.5, from: 120});          // 浪高几米：0.3 平静，1.5 有风，3 大浪，6 是大风里的长浪，浪头翻白。风从正前方往右偏 120 度吹来
 *   const boat = (t: number): [number, number] => [0, -5*t];      // 船在哪，x 和 z。要能算到开拍以前，航迹靠它倒推
 *   // build
 *   const sea = createSea(stage, {swell, boats: 1, clouds: true});     // sea.mesh 放进 objects
 *   // update
 *   const {at, turn} = swell.ride(boat, 12, t); hull.place(0, at, [1, 1, 1], turn);   // 船头朝 -z 建模，坐在浪上，跟着颠
 *   sea.update({boats: [{track: boat, length: 12, beam: 4}], weather: path.weather(t)}, t);
 *
 * 船头的浪花：createSea 里写 spray: true，船头就翻起一道白浪，甩出水花和水雾，水面上多一片泡沫。多大跟着船速走（6 米每秒约一米高），
 * 船头扎进浪里时更猛；船停下来就没有。要紧贴船身，船在水线处的形状照 halfBeam 建，或者用 entry 调到差不多。例子 samples/freighter.ts。
 *
 * 近处的浪有坡有尖，背着太阳的浪面透出青绿，太阳和月亮的光碎成一片片亮鳞，天上写了 clouds 水里也照得到云，都是自带的，不用写。
 * 最好看的是逆光：太阳压低、摆在镜头前方，eye 离水一两米。青绿深浅跟着 deep 走，晴天中午写深蓝 [.003, .028, .046]，傍晚可以绿一些 [.005, .06, .064]。
 *
 * 另外三样配着用：
 *   几点钟    lightAt: t => hourLight(17.5, 60)（timeline.ts），清晨 5.8、正午 12.5、日落 18.4、月夜 21
 *   能见度    air: {haze: 1/30000, thick: 1500, …}，前一个数是能看多远；贴着水的薄雾写 {haze: 1/700, thick: 55}，水上看不见岸，升高就看见了
 *   云        createBillow 的 layer，例如 {bottom: 700, top: 1500, cover: .55, puff: 200, patchy: 1}。同一张表交给 weather，海面上就有对得上的云影
 *
 * 镜头：贴着水面时让 eye 的高度跟着 swell.heightAt(x, z, t) 走，不会扎进水里。海、天、云不受 far 限制；
 * 远处的岛和船要写 far，同时 near 跟着高度加大（near: Math.max(.2, eye[1]*.02)），不然远处会闪。
 * 从低处一路升上去，高度按倍数走才匀：Math.exp(curve(时刻, 高度.map(Math.log))(t))。
 *
 * 多花多少：1080p 一片海一条船，几年前的游戏显卡每帧多 2 毫秒，没有显卡每帧多 0.3 秒；船每多一条，没有显卡时再多不到 0.1 秒；开 spray 再多 2 到 4 毫秒，没有显卡多 0.4 秒。
 * 镜头要沉到水下：createSea 里写 under: true，从底下仰看也是对的；水里的雾、光柱、水花、气泡见 underwater.ts。
 * 不合适：湖、河、岸边、要看见清楚倒影的静水，用 water.ts。没有拍岸的浪，也没有暴风雨里迎面立起来的浪墙。
 */
import type * as THREE from 'three';
import {AIR_GLSL} from './air';
import {LAMP_GLSL} from './lamps';
import {LAYER_GLSL, layerUniforms, type Billow} from './billow';
import {clamp01, seededRandom} from './maths';
import {PUFF_GLSL} from './sky';
import {SHADOW_GLSL} from './solids';
import type {Stage, V3} from './types';

export type Track = (t: number) => [x: number, z: number];
export type Boat = {track: Track; length: number; /** 船宽 */ beam: number; /** 白沫几秒散掉，不写按船的大小算：小船半分钟，大船三分钟 */ fade?: number;
  /** 下面两样配 spray 用。entry 是船头多尖：.5 圆钝（不写就是它），.75 货轮，1 是直削的楔子；spray 是浪花多大，1 照船速算 */ entry?: number; spray?: number};
/** 离船头 q 米处，水线上半边有多宽。浪花和白沫照它贴着船身走 */
export const halfBeam = (q: number, {length, beam, entry = 0.5}: Pick<Boat, 'length' | 'beam' | 'entry'>) => (beam / 2) * clamp01(q / (length * 0.3)) ** entry;

const LENGTHS = [173, 124, 86, 59, 41, 28, 19, 12.7, 8.4];
const HEIGHTS = [0.46, 0.38, 0.33, 0.27, 0.2, 0.145, 0.1, 0.066, 0.042];
const f = (n: number) => (Number.isInteger(n) ? `${n}.` : n.toFixed(6));
/** 0 到 1 的缓慢起伏。浪一片高一片低、浪脊不排成直线，都靠它。下面 GLSL 里是同一个式子，船才贴得住浪 */
const lull = (x: number, y: number) => 0.5 + 0.28 * Math.sin(x + 1.9 * Math.sin(y * 0.63 + 0.7)) + 0.22 * Math.sin(y * 1.31 - x * 0.47 + 1.6 * Math.sin(x * 0.81 + 2.1));

export type Swell = ReturnType<typeof createSwell>;
export function createSwell({height = 1.5, from = 120}: {height?: number; from?: number} = {}) {
  const random = seededRandom(1604);
  const size = height / 2.2;                                  // 上面两张表合起来是 2.2 米的浪
  const long = Math.min(1.9, Math.max(0.35, size ** 0.55));   // 浪越大，浪头之间也越远
  const waves = LENGTHS.map((length, i) => {
    const a = ((from + 180 + (random() - 0.5) * (70 + i * 9)) * Math.PI) / 180;
    const k = (Math.PI * 2) / (length * long);
    return {x: Math.sin(a) * k, z: -Math.cos(a) * k, k, w: Math.sqrt(9.81 * k), phase: random() * 6.28, a: HEIGHTS[i]! * size, warp: 0.5 + random()};
  });
  const shape = (x: number, z: number, t: number, blur: number) => {
    const [p, q] = [x / long, z / long];
    const drift = [(lull(p / 150, q / 150) - 0.5) * 5, (lull(q / 34, p / 34) - 0.5) * 5.5] as const;
    const groups = [lull(p / 190, q / 190), lull(q / 95 + 2, p / 95), lull(p / 52, q / 52 + 4)];
    const out: V3 = [0, 0, 0];
    waves.forEach((wave, i) => {
      const u = clamp01(((blur * wave.k) / 6.2832 - 0.14) / 0.2);
      const group = 0.22 + 1.56 * ((g => g * g * (3 - 2 * g))(clamp01((groups[i % 3]! - 0.3) / 0.4)));
      const a = wave.a * group * (1 - u * u * (3 - 2 * u));
      const phase = wave.x * x + wave.z * z - wave.w * t + wave.phase + drift[0] * wave.warp + drift[1] * (1.4 - wave.warp) * (i < 2 ? 0.07 : i < 5 ? 0.3 : 1);
      out[1] += a * Math.sin(phase);
      out[0] += (wave.x / wave.k) * a * 0.78 * Math.cos(phase);
      out[2] += (wave.z / wave.k) * a * 0.78 * Math.cos(phase);
    });
    return out;
  };
  /** 这一点的水面有多高，不含十几米以下的碎浪（起伏大约是浪高的一两成）。blur 是多少米以下的小浪也不算，给大船用 */
  const heightAt = (x: number, z: number, t: number, blur = 0) => {
    let [bx, bz] = [x, z];
    for (let i = 0; i < 4; i += 1) { const o = shape(bx, bz, t, blur); bx = x - o[0]; bz = z - o[2]; }   // 浪会把水往两边推，倒着找回原来那一点
    return shape(bx, bz, t, blur)[1];
  };
  return {
    height, heightAt, from, size, long,
    /** 船坐在浪上：放在哪、怎么歪，直接交给 place。船头朝 -z 建模，吃水线在 y = 0 */
    ride(track: Track, length: number, t: number): {at: V3; turn: V3} {
      const {x, z, dx, dz} = headingAt(track, t);
      const level = (along: number, across: number) => heightAt(x + dx * along - dz * across, z + dz * along + dx * across, t, length * 0.22);
      const [bow, stern, right, left] = [level(length * 0.4, 0), level(-length * 0.4, 0), level(0, length * 0.2), level(0, -length * 0.2)];
      const unit = (v: V3): V3 => { const l = Math.hypot(...v); return [v[0] / l, v[1] / l, v[2] / l]; };
      const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
      const back = unit([-dx, -(bow - stern) / (length * 0.8), -dz]);
      const up = unit(cross(back, [-dz, ((right - left) / (length * 0.4)) * 0.8, dx]));
      const side = cross(up, back);
      return {at: [x, (bow + stern + right + left) / 4, z], turn: [Math.atan2(-back[1], back[2]), Math.asin(Math.max(-1, Math.min(1, back[0]))), Math.atan2(-up[0], side[0])]};
    },
    glsl: /* glsl */ `
const int WAVES = ${waves.length};
const vec4 WAVE[${waves.length}] = vec4[${waves.length}](${waves.map(w => `vec4(${f(w.x)}, ${f(w.z)}, ${f(w.w)}, ${f(w.phase)})`).join(', ')});
const vec3 WAVE_AK[${waves.length}] = vec3[${waves.length}](${waves.map(w => `vec3(${f(w.a)}, ${f(w.k)}, ${f(w.warp)})`).join(', ')});
const float SIZE = ${f(size)}; const float LONG = ${f(long)};
float lull(vec2 p){ return .5 + .28*sin(p.x + 1.9*sin(p.y*.63 + .7)) + .22*sin(p.y*1.31 - p.x*.47 + 1.6*sin(p.x*.81 + 2.1)); }
void moods(vec2 p, out vec2 drift, out vec3 group){
  p /= LONG;
  drift = vec2(lull(p/150.) - .5, lull(p.yx/34.) - .5)*vec2(5., 5.5);
  group = .22 + 1.56*smoothstep(.3, .7, vec3(lull(p/190.), lull(p.yx/95. + vec2(2., 0.)), lull(p/52. + vec2(0., 4.))));
}
float phaseOf(int i, vec2 p, vec2 d){ return dot(WAVE[i].xy, p) - WAVE[i].z*uTime + WAVE[i].w + d.x*WAVE_AK[i].z + d.y*(1.4 - WAVE_AK[i].z)*(i < 2 ? .07 : i < 5 ? .3 : 1.); }
/** 水面推到哪。spacing 是网格多稀，盖不住的浪慢慢收掉 */
vec3 swellAt(vec2 p, float spacing){
  vec3 o = vec3(0.), group; vec2 d; moods(p, d, group);
  for (int i = 0; i < WAVES; i++) {
    float room = 1. - smoothstep(.14, .34, spacing*WAVE_AK[i].y/6.2832);
    if (room <= 0.) continue;
    float th = phaseOf(i, p, d), a = WAVE_AK[i].x*group[i%3]*room;
    o.y += a*sin(th); o.xz += WAVE[i].xy/WAVE_AK[i].y*a*.78*cos(th);
  }
  return o;
}
/** 坡度。foot 是一个像素盖住多少米；盖不下的浪不算进坡度，算进 lost（这一格里波面有多散）。stir 把浪脊打乱：从高处一眼看几公里，九道浪叠出来的花纹会排成一条条平行线 */
vec2 slopeAt(vec2 p, float foot, vec2 stir, inout float lost){
  vec2 s = vec2(0.), d; vec3 group; moods(p, d, group);
  for (int i = 0; i < WAVES; i++) {
    float see = 1. - smoothstep(.035, .22, foot*WAVE_AK[i].y/6.2832), steep = WAVE_AK[i].x*WAVE_AK[i].y;
    lost += .5*steep*steep*(1. - see*see);
    if (see > 0.) s += WAVE[i].xy*WAVE_AK[i].x*group[i%3]*cos(phaseOf(i, p, d) + (4. + 60.*WAVE_AK[i].y)*dot(stir, vec2(cos(float(i)*2.4), sin(float(i)*2.4))))*see;
  }
  return s;
}
`,
  };
}

/** 碎浪一共几道、最长的占几米、最短是最长的几分之一、往横里推多少。推得越多浪尖越尖，浪谷越平 */
const CHOP = [{count: 26, patch: 44, low: 3, high: 17, lean: 0.85, spread: 0.95, pixels: 256}, {count: 32, patch: 5.7, low: 2, high: 36, lean: 0.7, spread: 1.4, pixels: 512}] as const;
/**
 * 十几米到一拃长的碎浪。每帧先把几十道小浪叠好存成两张小图（高低、往两边的坡度、坡度的平方），海面上每一点查图就行，不用一道一道现算。
 * 存坡度的平方是为了远处：一个像素盖住好多道浪，坡互相抵掉，剩下平方减去它，就是这一格里浪面还有多散，太阳光路照它铺开。
 */
function createChop(stage: Stage, swell: Swell) {
  const {three} = stage, random = seededRandom(733), long = Math.max(0.42, swell.long), power = 0.2 + 0.86 * Math.min(Math.sqrt(swell.size), 1.3);
  const camera = new three.Camera(), scene = new three.Scene(), sheet = new three.PlaneGeometry(2, 2);
  const layers = CHOP.map(({count, patch, low, high, lean, spread, pixels}, which) => {
    const side = patch * (which ? Math.min(1.25, long ** 0.4) : long);
    const list = Array.from({length: count}, (_, i) => {
      const u = (i + 0.5) / count, many = low * (high / low) ** u, a = ((swell.from + 180) * Math.PI) / 180 + (random() + random() + random() - 1.5) * spread * (0.7 + 0.9 * u);
      const [x, z] = [Math.round(Math.sin(a) * many) || (which ? 0 : 1), Math.round(-Math.cos(a) * many) || 1], k = (Math.PI * 2 * Math.hypot(x, z)) / side;
      return {x: (x * Math.PI * 2) / side, z: (z * Math.PI * 2) / side, tall: ((which ? 0.064 : 0.05) * power * (0.7 + 0.6 * random())) / k, w: Math.sqrt(9.81 * k), phase: random() * 6.2832};
    });
    const target = new three.WebGLRenderTarget(pixels, pixels, {type: three.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: three.LinearMipmapLinearFilter, magFilter: three.LinearFilter, wrapS: three.RepeatWrapping, wrapT: three.RepeatWrapping});
    const waves = list.map(one => new three.Vector4(one.x, one.z, one.tall, 0));
    const material = new three.ShaderMaterial({
      depthTest: false, depthWrite: false, uniforms: {uWave: {value: waves}},
      vertexShader: 'void main(){ gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: /* glsl */ `
        uniform vec4 uWave[${count}];
        void main(){
          vec2 here = gl_FragCoord.xy*${f(side / pixels)}, from = here, push, slope; float high, xx, xz, zz;
          for (int again = 0; again < 3; again++) {                                 // 浪把水往浪尖上推，倒着找回推过来以前在哪
            push = slope = vec2(0.); high = xx = xz = zz = 0.;
            for (int i = 0; i < ${count}; i++) {
              vec4 w = uWave[i]; float th = dot(w.xy, from) + w.w, s = sin(th)*w.z, c = cos(th)*w.z, tight = ${f(lean)}*c/length(w.xy);
              high += c; slope -= w.xy*s; push -= w.xy*s*${f(lean)}/length(w.xy);
              xx += tight*w.x*w.x; xz += tight*w.x*w.y; zz += tight*w.y*w.y;
            }
            if (again < 2) from = here - push;
          }
          float a = 1. - xx, d = 1. - zz; slope = vec2(d*slope.x + xz*slope.y, xz*slope.x + a*slope.y)/max(a*d - xz*xz, .25);
          gl_FragColor = vec4(high, slope, dot(slope, slope));
        }`,
    });
    const mesh = new three.Mesh(sheet, material);
    mesh.frustumCulled = false;
    return {side, list, waves, target, material, mesh};
  });
  let when = NaN;
  return {
    uniforms: {uChopA: {value: layers[0]!.target.texture}, uChopB: {value: layers[1]!.target.texture}},
    glsl: /* glsl */ `
uniform sampler2D uChopA; uniform sampler2D uChopB;
const mat2 CHOP_TURN = mat2(.87, .493, -.493, .87);
/** 十几米到两三米的浪有多高。同一张图转个角度、放大一号再叠一遍，就看不出一格一格重复 */
float chopHigh(vec2 p, float spacing){
  float l = max(log2(spacing*${f(256 / layers[0]!.side)}) + .6, 0.);
  return textureLod(uChopA, p/${f(layers[0]!.side)}, l).x + textureLod(uChopA, CHOP_TURN*p/${f(layers[0]!.side * 1.618)} + .37, max(l - .69, 0.)).x*.9;
}
/** 碎浪的坡度。wide 是一个像素横着盖住多少米，gust 是这一片风大风小；盖不下的算进 lost */
vec2 chopSlope(vec2 p, float wide, float gust, inout float lost){
  float a = max(log2(wide*${f(256 / layers[0]!.side)}), 0.), b = max(log2(wide*${f(512 / layers[1]!.side)}), 0.);
  vec3 one = textureLod(uChopA, p/${f(layers[0]!.side)}, a).yzw, two = textureLod(uChopA, CHOP_TURN*p/${f(layers[0]!.side * 1.618)} + .37, max(a - .69, 0.)).yzw;
  vec3 three = textureLod(uChopB, p/${f(layers[1]!.side)}, b).yzw, four = textureLod(uChopB, CHOP_TURN*p/${f(layers[1]!.side * 0.43)} + .19, b + 1.22).yzw;
  one.z -= dot(one.xy, one.xy); two.z -= dot(two.xy, two.xy); three.z -= dot(three.xy, three.xy); four.z -= dot(four.xy, four.xy);
  lost += .5*max(one.z + .31*two.z + gust*gust*(three.z + .5*four.z), 0.);
  return one.xy + (two.xy*CHOP_TURN)*.556 + gust*(three.xy + (four.xy*CHOP_TURN)*.7);
}
`,
    /** 画海面之前调一次，同一刻只算一遍 */
    bake(renderer: THREE.WebGLRenderer, t: number) {
      if (t === when) return;
      when = t;
      const previous = renderer.getRenderTarget();
      for (const {list, waves, target, mesh} of layers) {
        list.forEach((one, i) => { waves[i]!.w = (one.phase - one.w * t) % 6.283185307; });
        scene.children = [mesh];
        renderer.setRenderTarget(target);
        renderer.render(scene, camera);
      }
      renderer.setRenderTarget(previous);
    },
    dispose() { sheet.dispose(); for (const one of layers) { one.target.dispose(); one.material.dispose(); } },
  };
}

/** 这一刻船在哪、朝哪、多快 */
function headingAt(track: Track, t: number) {
  const [[x, z], [ax, az], [bx, bz]] = [track(t), track(t - 0.05), track(t + 0.05)];
  const [mx, mz] = [bx - ax, bz - az];
  const moved = Math.hypot(mx, mz);
  return {x, z, dx: moved > 1e-6 ? mx / moved : 0, dz: moved > 1e-6 ? mz / moved : -1, speed: moved * 10};
}

const POINTS = 32;
/** 人在水下 deep 米，朝 d 看过去水是什么颜色：往上是亮的青绿，往下越来越深，太阳那边亮一团 */
export const WATER_GLSL = /* glsl */ `
vec3 waterAt(vec3 d, float deep){
  vec3 up = vec3(.30, .92, .86), side = vec3(.022, .165, .185), down = vec3(.004, .035, .05);
  vec3 c = d.y > 0. ? mix(side, up, pow(d.y, 1.6)) : mix(side, down, pow(-d.y, .55));
  float s = max(dot(d, normalize(vec3(uSun.x, uSun.y*1.6, uSun.z))), 0.);
  c += vec3(.5, 1., .85)*(.20*pow(s, 5.) + .5*pow(s, 40.));
  return c*exp(-max(deep, 0.)*vec3(.037, .018, .016))*uSunColor.g*.23;
}
`;
const LAMPS = 4;

export function createSea(stage: Stage, input: {
  swell: Swell;
  /** 同时最多几条船，空海面不用写 */
  boats?: number;
  /** 海面上要不要云影。写了，update 里就把 billow 那张表也交进来 */
  clouds?: boolean;
  /** 深水的颜色，不写是大洋的深蓝 */
  deep?: V3;
  /** 镜头会不会沉到水下。写了，从底下仰看，头顶一圈是天，再往外水面像镜子 */
  under?: boolean;
  /** 船头要不要翻起白浪、甩出水花 */
  spray?: boolean;
}) {
  const {three, air, noise} = stage;
  const {swell, clouds = false, deep = [0.0024, 0.018, 0.04], under = false, spray = false} = input;
  const boats = Math.max(1, input.boats ?? 1);                            // 空海面写 0 也行：留一个空位，着色器里的数组不能是 0 长
  const chop = createChop(stage, swell);
  // 一圈圈往外放大的网格，跟着镜头走，从半米铺到两百多公里。y 里存这一圈有多稀
  const [RINGS, SPOKES, INNER, OUTER] = [210, 288, 0.6, 260000];
  const grow = (OUTER / INNER) ** (1 / (RINGS - 1));
  const position = new Float32Array((RINGS * SPOKES + 1) * 3);
  position.set([0, 0.02, 0], 0);
  const index: number[] = [];
  for (let r = 0; r < RINGS; r += 1) {
    const radius = INNER * grow ** r;
    for (let s = 0; s < SPOKES; s += 1) {
      const a = ((s + (r % 2) * 0.5) / SPOKES) * Math.PI * 2;
      position.set([Math.cos(a) * radius, radius * (grow - 1), Math.sin(a) * radius], (1 + r * SPOKES + s) * 3);
      const [here, next] = [1 + r * SPOKES + s, 1 + r * SPOKES + ((s + 1) % SPOKES)];
      if (r === 0) index.push(0, next, here);
      if (r === RINGS - 1) continue;
      if (r % 2) index.push(here, next, next + SPOKES, here, next + SPOKES, here + SPOKES);
      else index.push(here, next, here + SPOKES, next, next + SPOKES, here + SPOKES);
    }
  }
  const geometry = new three.BufferGeometry();
  geometry.setAttribute('position', new three.BufferAttribute(position, 3));
  geometry.setIndex(index);

  // 每条船占两行：走过的点（x、z、沿路离船多远、什么时候经过），和那时的船头朝向
  const trail = new Float32Array(POINTS * boats * 2 * 4);
  const trails = new three.DataTexture(trail, POINTS, boats * 2, three.RGBAFormat, three.FloatType);
  const layers = clouds ? layerUniforms(stage) : undefined;
  const vectors = (n: number) => ({value: Array.from({length: n}, () => new three.Vector4())});
  const uniforms = {
    ...air.uniforms, ...layers?.uniforms, uNoise: {value: noise}, ...chop.uniforms, uPix: {value: 0.001}, uDeep: {value: new three.Vector3(...deep)},
    ...(spray ? {uBow: vectors(boats)} : {}), uTrail: {value: trails}, uBoat: vectors(boats), uRound: vectors(boats), uLamp: vectors(LAMPS), uLampColor: {value: Array.from({length: LAMPS}, () => new three.Vector3())},
    uShadowMap: {value: null as THREE.Texture | null}, uShadowMatrix: {value: new three.Matrix4()}, uShadowOn: {value: new three.Vector3()},
  };
  const material = new three.ShaderMaterial({
    // 从高处往下看，深度一格就是好几米，水面会从甲板里穿出来，所以让它一律往后退几格
    uniforms, side: three.DoubleSide, polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: 4,
    vertexShader: /* glsl */ `
      ${AIR_GLSL} ${swell.glsl} ${chop.glsl}
      varying vec3 vWorld; varying vec2 vBase;
      void main(){
        vBase = cameraPosition.xz + position.xz;
        vec3 o = swellAt(vBase, position.y);
        vWorld = vec3(vBase.x + o.x, o.y + chopHigh(vBase, position.y)*smoothstep(1.5, 8., length(position.xz)), vBase.y + o.z);   // 碎浪的起伏在镜头跟前收掉：机位和镜头上的水线照 heightAt 走，它不算碎浪
        gl_Position = projectionMatrix*viewMatrix*vec4(vWorld, 1.);
        gl_Position.z = min(gl_Position.z, gl_Position.w);   // 比 far 更远的海也照画
      }`,
    fragmentShader: /* glsl */ `
      ${AIR_GLSL} ${SHADOW_GLSL} ${swell.glsl} ${chop.glsl} ${clouds ? LAYER_GLSL : ''}
      ${air.lamps ? LAMP_GLSL : ''}${under ? WATER_GLSL : ''}
      uniform sampler2D uNoise; ${PUFF_GLSL} uniform sampler2D uTrail; uniform float uPix; uniform vec3 uDeep;
      ${spray ? `uniform vec4 uBow[${boats}];` : ''}uniform vec4 uBoat[${boats}]; uniform vec4 uRound[${boats}]; uniform vec4 uLamp[${LAMPS}]; uniform vec3 uLampColor[${LAMPS}];
      varying vec3 vWorld; varying vec2 vBase;

      float cloudOver(vec2 p){ ${clouds ? 'return uLayer.z > 0. ? smoothstep(0., .5, liftAt(overAt(p))) : 0.;' : 'return 0.;'} }
      /** 碎光的颗粒：站得越高，花纹铺得越大，一粒总是一两个像素，高处看不会一格一格重复 */
      float glintAt(vec2 p, float foot){
        float e = max(log2(max(foot, .01)/.8), 0.), k = floor(e), u = e - k, a = exp2(k), l = max(log2(max(foot, .01)*256./(23.*a)), 0.);
        vec2 q = vec2(p.x*.53 - p.y*.85, p.x*.85 + p.y*.53), run = uTime*vec2(.05, .03)/a;
        float one = textureLod(uNoise, p/(23.*a) + run, l).b*textureLod(uNoise, q/(37.*a) - run.yx, max(l - .68, 0.)).b;
        a *= 2.; run *= .5; l = max(l - 1., 0.);
        return mix(one, textureLod(uNoise, p/(23.*a) + run, l).b*textureLod(uNoise, q/(37.*a) - run.yx, max(l - .68, 0.)).b, u*u*(3. - 2.*u));
      }
      /** 离第 i 条船走过的路最近的一点：x 沿路离船多远，y 偏左右多少，z 是什么时候经过的。绕圈时新的压住旧的 */
      bool besideTrail(int i, vec2 p, float wide, out vec3 o){
        float best = 1e9; o = vec3(0.);
        vec4 a = texelFetch(uTrail, ivec2(0, i*2), 0); vec2 ta = texelFetch(uTrail, ivec2(0, i*2 + 1), 0).xy;
        float da = dot(p - a.xy, ta);
        for (int k = 1; k < ${POINTS}; k++) {
          vec4 b = texelFetch(uTrail, ivec2(k, i*2), 0); vec2 tb = texelFetch(uTrail, ivec2(k, i*2 + 1), 0).xy;
          float db = dot(p - b.xy, tb), len = b.z - a.z;
          if (da <= 0. && db > 0. && len > .01) {
            float u = da/(da - db), u2 = u*u, u3 = u2*u;                       // 两点之间按弧线走，转弯处才不是折线
            vec2 on = (2.*u3 - 3.*u2 + 1.)*a.xy - (u3 - 2.*u2 + u)*len*ta + (3.*u2 - 2.*u3)*b.xy - (u3 - u2)*len*tb;
            vec2 way = normalize(mix(ta, tb, u)); float off = dot(p - on, vec2(-way.y, way.x));
            if (abs(off) < abs(best) && (a.z < o.x + wide*8. || abs(best) > wide*.7 + .17*sqrt(min(wide/25., 1.))*pow(max(o.x, 0.), .72))) { best = off; o = vec3(mix(a.z, b.z, u), off, mix(a.w, b.w, u)); }
          }
          a = b; ta = tb; da = db;
        }
        return best < 1e8;
      }
      /** 船留下的白沫。milk 是搅进水里的气泡，发青；hull 是船身映在水里的暗 */
      float wakes(vec2 p, float foot, inout float milk, inout vec2 slope, inout float hull){
        float foam = 0.;
        for (int i = 0; i < ${boats}; i++) {
          float L = uBoat[i].x, B = uBoat[i].y, v = uBoat[i].z, fade = uBoat[i].w;
          if (L <= 0. || distance(p, uRound[i].xy) > uRound[i].z) continue;
          vec3 at; if (!besideTrail(i, p, B, at)) continue;
          float a = at.x, b = at.y, old = uTime - at.z, run = clamp(v*v/(9.81*L)*6., 0., 1.), small = clamp(L/130., .1, 1.);   // run：船跑得有多猛
          if (abs(b) > B*2. + .42*max(a + L*.5, 0.)) continue;
          float along = ${spray ? '(at.z*max(uRound[i].w, .5) - min(a, 0.))' : 'at.z*max(uRound[i].w, .5)'}/small, lat = b/small + (texture2D(uNoise, vec2(at.z*.021, float(i)*.17)).g - .5)*min(max(a, 0.)*.05/small, 16.);
          vec4 coarse = texture2D(uNoise, vec2(along/230., lat/52. + float(i)*.37)), fine = texture2D(uNoise, vec2(along/47., lat/15. + float(i)*.21)), lacy = texture2D(uNoise, vec2(along/13.5, lat/6.1 + float(i)*.11));
          float s = a - L*.46, age = exp(-old/fade), blur = smoothstep(1.2*small, 8.*small, foot);
          if (s > -L*.06) {                                                       // 船尾搅出来的一条
            float back = max(s, 0.), wide = B*.44 + .15*sqrt(min(B/25., 1.))*pow(back, .72) + B*.22*smoothstep(0., L*.3, back), side = abs(lat*small);
            float edge = 1. - smoothstep(wide*.55, wide*1.12, side + (coarse.g - .5)*wide*.8 + (fine.g - .5)*wide*.35);
            float grain = fine.b*.38 + coarse.b*.22 + lacy.b*.26 + lacy.g*.14, crisp = edge*smoothstep(-L*.06, 0., s)*smoothstep(0., .25, run);
            foam += crisp*mix(smoothstep(.9 - age*.62, 1.16 - age*.52, grain + .24), age*.66, blur)*(.62 + .38*age);
            foam += .42*age*smoothstep(0., .25, run)*exp(-pow((side - wide*.84)/(wide*.17 + .4*small), 2.))*smoothstep(.42, .75, fine.b*.6 + lacy.b*.4)*(1. - blur);
            milk += crisp*exp(-old/(fade*2.2))*.62;
          }
          float q = a + L*.5;                                                      // 从船头往后量
          if (q > -B*.2 && q < L*1.05) {
            float shell = B*.5*${spray ? 'pow(clamp(q/(L*.3), 1e-4, 1.), uBow[i].y)' : 'sqrt(clamp(q/(L*.3), 0., 1.))'}*sqrt(clamp((L*1.02 - q)/(L*.14), 0., 1.)), skirt = B*(.05 + .22*q/L)*(.5 + coarse.g);
            foam += (.2 + .8*run)*(1. - smoothstep(shell + skirt*.35, shell + skirt, abs(b)))*smoothstep(shell - B*.12, shell - B*.02, abs(b))*smoothstep(.3, .66, fine.b*.6 + lacy.b*.4)${spray ? '*smoothstep(-B*.2, B*.1, q)' : ''};
            hull = max(hull, (1. - smoothstep(0., B*.8, abs(b) - shell))${spray ? '*smoothstep(-B*.2, B*.3, q)' : ''});
          }
          if (run > .02 && q > 0.) {                                               // 船头劈开的两道斜浪，还有船后一道道的横浪
            float arm = B*.3 + .315*q, thick = B*.06 + .04*q, off = (abs(b) - arm)/thick, near = exp(-q/(L*(.25 + .6*run))), k = 9.81/max(v*v, 1.);
            foam += run*.86*exp(-off*off)*near*smoothstep(.4 - .22*near, .74 - .1*near, fine.b*.55 + lacy.b*.45)${spray ? '*smoothstep(0., B*.8, q)' : ''};
            vec2 way = normalize(texelFetch(uTrail, ivec2(1, i*2 + 1), 0).xy);
            slope += way*smoothstep(arm*1.05, arm*.8, abs(b))*exp(-q/(L*(1.2 + 2.*run)))*run*.1*sin(q*k + abs(b)*k*1.5)*(1. - smoothstep(.4, 2., foot*k));
          }
${spray ? /* glsl */ `          float H = uBow[i].x;
          if (H > .02 && q > -H*1.5 && q < L) {                                     // 船头翻起来的浪落回水面：外面一条翻滚的白边，里面是搅碎的网状泡沫，一路拖到船身中间
            float away = abs(b) - B*.5*pow(clamp(q/(L*.3), 1e-4, 1.), uBow[i].y), wide = H*1.5 + .17*max(q, 0.), back = max(q, 0.)/H, much = min(H*1.5, 1.);
            vec4 net = texture2D(uNoise, p/(H*5.3 + 2.)), web = texture2D(uNoise, p.yx/(H*1.9 + .8) + .3), bits = texture2D(uNoise, p/(H*.6 + .3));
            float lace = (1. - abs(net.g - .5)*2.6)*.42 + (1. - abs(web.g - .5)*2.4)*.34 + bits.b*.24;
            wide *= .72 + .56*net.r;
            float roll = exp(-pow((away - wide)/(H*.5 + .05*max(q, 0.)), 2.)), inside = smoothstep(wide*1.2, wide*.75, away)*smoothstep(-H, 0., away), ahead_ = smoothstep(-H*1.5, H*.3, q);
            foam += much*ahead_*(roll*exp(-back/13.)*smoothstep(.45, .85, lace)*1.2 + inside*smoothstep(.5 + .3*(1. - exp(-back/16.)), .86 + .06*(1. - exp(-back/16.)), lace)*exp(-back/42.)*1.1 + inside*exp(-back/6.)*.6);
            milk += much*ahead_*inside*exp(-back/22.)*.7;
          }
` : ''}        }
        return foam;
      }

      void main(){
        vec3 ray = vWorld - cameraPosition; float far = length(ray); vec3 v = -ray/far;
        vec2 p = vBase;
        float foot = far*uPix/sqrt(max(abs(v.y), .03));                            // 一个像素盖住多少米，斜着看会拉长
        float shaded = calm(sunlight(vWorld, vec3(0., 1., 0.)));
        float sunny = 1. - .72*cloudOver(p + uSun.xz/max(uSun.y, .2)*${clouds ? 'mix(uLayer.x, uLayer.y, .3)' : '0.'});
        vec3 dome = uZenith*1.5 + uHorizon*.55;

        // ---------- 波面 ----------
        float lost = .002*min(SIZE*1.6, 1.);
        float high_ = smoothstep(.22, .9, foot); vec2 stir = vec2(0.);
        if (high_ > 0.) stir = high_*(texture2D(uNoise, p/2300.).rg + .6*texture2D(uNoise, vec2(p.x*.83 - p.y*.56, p.x*.56 + p.y*.83)/870.).gr - .8);
        vec2 slope = slopeAt(p, foot, stir, lost);
        float near3 = 1. - smoothstep(.16, 1., foot);
        vec4 gust = texture2D(uNoise, p/5200. + uTime*.0006), gust2 = texture2D(uNoise, p.yx/1350. - uTime*.001), gust3 = texture2D(uNoise, p/290. + uTime*.003);
        float aloft = smoothstep(1.2, 5., foot);                                   // 从几千米高看，小块的花纹会一格一格重复，换成斜着铺的大块
        gust3 = mix(gust3, vec4(.5), aloft);
        gust2 = mix(gust2, texture2D(uNoise, vec2(p.x*.83 - p.y*.56, p.x*.56 + p.y*.83)/3300. + .21), .62*aloft);
        float blow = .4 + 1.2*(gust.r*.45 + gust2.r*.35 + gust3.g*.2);
        slope += chopSlope(p, far*uPix, blow, lost);
        float milk = 0., hull = 0., foam = wakes(p, foot, milk, slope, hull);

${under ? `        if (!gl_FrontFacing) {                                                        // 从水下往上看：光拐一个弯出去，太斜就出不去，照出深处
          vec3 n = normalize(vec3(slope.x*1.5, -1., slope.y*1.5)), out_ = refract(-v, n, 1.333), color;
          if (dot(out_, out_) > .01) {
            float s = max(dot(out_, uSun), 0.), graze = pow(1. - max(dot(v, n), 0.), 3.);
            color = (skyColor(vec3(out_.x, abs(out_.y), out_.z))*.8 + uSunColor*(.4*pow(s, 7.) + 2.6*pow(s, 90.)))*vec3(.62, 1., .95)*(1. - graze*.8);
          } else color = waterAt(normalize(reflect(-v, n)), -cameraPosition.y)*1.25;
          color = mix(color, vec3(.52, .92, .88)*uSunColor.g*.3, clamp(foam*.9 + milk*.6, 0., 1.)*.85);
          gl_FragColor = vec4(color*mix(1., shaded, .6), 1.);
          return;
        }
` : ''}        vec3 n = normalize(vec3(-slope.x, 1., -slope.y));
        float nv = dot(n, v);
        if (nv < .04) { n = normalize(n + v*(.04 - nv)); nv = max(dot(n, v), .02); }
        float sigma = sqrt(lost), fresnel = .02 + .98*pow(1. - nv, 5.*exp(-2.69*sigma))/(1. + 22.7*pow(sigma, 1.5));

        // ---------- 倒映的天和水的本色 ----------
        vec3 r = reflect(-v, n); r.y = abs(r.y) + sigma*.55 + .03;                  // 浪越碎，照到的天越靠上
        r = normalize(r);
        vec3 sky = puffsOver(skyColor(r), r)*vec3(.92, .97, 1.);
        ${clouds ? /* glsl */ `vec3 calm_ = reflect(-v, normalize(vec3(-slope.x*.25, 1., -slope.y*.25))); calm_.y = max(abs(calm_.y), .1);
        float away = (uLayer.x + (uLayer.y - uLayer.x)*.3)/calm_.y;
        sky = mix(sky, uHorizon*.85 + uSunColor*.22, cloudOver(p + calm_.xz*away)*.34*smoothstep(12., 4., away/max(uLayer.x, 1.)));` : ''}
        sky *= 1. - .6*hull;
        vec3 sunFlat = uSunColor*max(uSun.y, 0.)*1.7*sunny*mix(1., shaded, .8);
        vec3 body = uDeep*(sunFlat*1.25 + dome);
        vec2 toward = normalize(uSun.xz + 1e-4);
        float thin = .1 + 1.05*smoothstep(.1, 1.3, vWorld.y/max(SIZE, .3)), face = clamp(dot(slope, toward) + .1, 0., .7), through = pow(max(dot(-v.xz, toward), 0.), 3.)*face*(.15 + 2.5*face)*thin;
        body += vec3(.008, .125, .1)*uSunColor*sunny*(through*.6*pow(1. - max(v.y, 0.), 4.) + .05*smoothstep(.4, 1.8, vWorld.y))*(1. - smoothstep(250., 1400., far));   // 逆着光平看，朝着镜头的浪面透出青绿，越近浪尖越薄越亮
        body = mix(body, vec3(.04, .19, .215)*(sunFlat*.55 + dome*.6), clamp(milk*.72, 0., .8));
        vec3 color = mix(body, sky, clamp(fresnel, 0., 1.));

        // ---------- 太阳的碎光：要把太阳照进眼睛，波面得斜多少？斜成那样的波面占多少？----------
        vec3 h = normalize(v + uSun);
        vec2 need = vec2(-h.x, -h.z)/h.y - slope;
        float spread = lost + .0024, share = exp(-dot(need, need)/(2.*spread))/(6.2832*spread);
        float glitter = share*(.02 + .98*pow(1. - max(dot(v, h), 0.), 5.))/(4.*max(nv, .12)*pow(h.y, 4.));
        float spark = texture2D(uNoise, p/2.3 + uTime*vec2(.21, .13)).b*texture2D(uNoise, p.yx/3.1 - uTime*vec2(.17, .23)).b;
        float glint = texture2D(uNoise, p/23. + uTime*vec2(.05, .03)).b*texture2D(uNoise, p.yx/37. - uTime*vec2(.03, .05)).b;
        float above = smoothstep(.7, 1.6, foot);                                    // 从高处看颗粒细、反差小，只剩一层毛茸茸的亮
        if (above > 0.) glint = mix(glint, glintAt(p, foot), above);
        float grainy = mix(1., smoothstep(.3, .62, spark)*4.2, (1. - smoothstep(.3, 5., foot))*.3);
        grainy *= mix(1., mix(.22 + 5.5*smoothstep(.26, .56, glint), .16 + .3*smoothstep(.12, .42, glint), above), smoothstep(.5, 3., foot)*(1. - smoothstep(9., 30., foot)));
        float shine = glitter*3.*grainy*(.16 + 1.35*smoothstep(.36, .68, gust2.g*.36 + gust.g*.3 + gust3.r*.34));
        color += uSunColor*vec3(1., .985, .95)*shine/(1. + shine*mix(.13, .6, smoothstep(.3, 1.5, foot)))*sunny*sunny*mix(1., shaded, .9)*smoothstep(-.01, .03, uSun.y);

        // ---------- 白沫：风大了浪尖自己会翻白 ----------
        float windy = clamp((SIZE*2.2 - .5)/3.2, 0., 1.);
        float cap = smoothstep(mix(1.5, 0., windy), mix(2.3, .75, windy), vWorld.y/SIZE*.55 + .7*(texture2D(uNoise, p/97. + uTime*.004).r - .5)*2.);
        cap *= smoothstep(mix(.56, .4, windy), mix(.8, .66, windy), texture2D(uNoise, p/137. - uTime*vec2(.0008, .0012)).g*.45 + texture2D(uNoise, vec2(p.x*.82 - p.y*.57, p.x*.57 + p.y*.82)/83.).b*.55)*(1. - smoothstep(4., 14., foot));
        foam = clamp(foam + cap*.9*smoothstep(.45, .7, gust.r*.6 + gust2.r*.4 + mix(.08, .3, windy)), 0., 1.);
        vec3 white = vec3(.78, .825, .84)*(sunFlat*.46 + dome*.78)*(.5 + .52*texture2D(uNoise, p/7.7).g + .34*texture2D(uNoise, p/31.).g + .3*(texture2D(uNoise, p/1.9).b - .5)*near3);
        color = mix(color, white, foam*(.55 + .39*foam));

        // ---------- 灯火映在水里，碎成一片片 ----------
        for (int i = 0; i < ${LAMPS}; i++) {
          if (uLamp[i].w <= 0.) continue;
          vec3 to = uLamp[i].xyz - vWorld; float d2 = dot(to, to), size = uLamp[i].w;
          float mirror = pow(max(dot(reflect(-v, n), to/sqrt(d2)), 0.), mix(130., 24., smoothstep(0., .04, sigma*sigma)));
          color += uLampColor[i]*(mirror*.5*mix(smoothstep(.12, .4, spark), .35, smoothstep(.3, 4., foot)) + (.02 + .3*foam)*max(to.y, 0.)/sqrt(d2))*size*size/(size*size + d2);
        }
        ${air.lamps ? `vec3 lampLit, lampGloss, lampBack, lampRoom;
        studioLight(vWorld, n, vec3(0., 1., 0.), v, .2, vec3(.02), lampLit, lampGloss, lampBack, lampRoom);
        color += (body*lampLit + lampGloss)*1.7;` : ''}
        // 站到几千米高，天边那一段海化进天里，不留一条硬边
        gl_FragColor = vec4(mix(throughAir(color, cameraPosition, vWorld), skyColor(normalize(vec3(-v.x, max(-v.y, .004), -v.z))), smoothstep(5e4, 2.2e5, far)), 1.);
      }`,
  });
  const mesh = new three.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 1.6;   // 排在天后面画：几十公里外的海和天深度一样，后画的才压得住
  const bows = spray ? Array.from({length: boats}, (_, i) => createBow(stage, swell, uniforms, i)) : [];
  if (bows.length) mesh.add(...bows.flatMap(one => one.meshes));
  const pixels = new three.Vector2();
  mesh.onBeforeRender = (renderer, _scene, camera) => {
    chop.bake(renderer, uniforms.uTime.value);
    const height = renderer.getRenderTarget()?.height ?? renderer.getDrawingBufferSize(pixels).y;
    uniforms.uPix.value = 2 / (camera as THREE.PerspectiveCamera).projectionMatrix.elements[5]! / height;
  };
  return {
    mesh, uniforms,
    /** 每帧调用。lamps 是照到水面的灯火：在哪、多亮（颜色可以大于 1）、照多远 */
    update(now: {boats?: Boat[]; weather?: Pick<Billow, 'wind' | 'layer'>; lamps?: {at: V3; color: V3; reach: number}[]}, t: number) {
      for (let i = 0; i < boats; i += 1) {
        const boat = now.boats?.[i];
        if (!boat) { uniforms.uBoat.value[i]!.set(0, 0, 0, 0); bows[i]?.update(undefined, t); continue; }
        const {track, length, beam, fade = 12 * Math.sqrt(length)} = boat;
        const here = headingAt(track, t);
        const put = (k: number, x: number, z: number, away: number, when: number, dx: number, dz: number) => {
          trail.set([x, z, away, when], (i * 2 * POINTS + k) * 4);
          trail.set([dx, dz, 0, 0], ((i * 2 + 1) * POINTS + k) * 4);
        };
        const ahead = length * 0.75;
        put(0, here.x + here.dx * ahead, here.z + here.dz * ahead, -ahead, t, here.dx, here.dz);
        let [x, z, away] = [here.x, here.z, 0];
        const [low, high] = [[x, z], [x, z]] as [[number, number], [number, number]];   // 航迹占的地方，圈外的水面不用算
        for (let k = 1; k < POINTS; k += 1) {
          const when = t - fade * 3.5 * ((k - 1) / (POINTS - 2)) ** 1.8;      // 离船近的地方点密一些
          const then = headingAt(track, when);
          away += Math.hypot(then.x - x, then.z - z);
          [x, z] = [then.x, then.z];
          low[0] = Math.min(low[0], x); low[1] = Math.min(low[1], z); high[0] = Math.max(high[0], x); high[1] = Math.max(high[1], z);
          put(k, x, z, away, when, then.dx, then.dz);
        }
        uniforms.uBoat.value[i]!.set(length, beam, here.speed, fade);
        const rise = bows[i]?.update(boat, t);
        if (rise !== undefined) uniforms.uBow!.value[i]!.set(rise, boat.entry ?? 0.5, 0, 0);
        uniforms.uRound.value[i]!.set((low[0] + high[0]) / 2, (low[1] + high[1]) / 2, Math.hypot(high[0] - low[0], high[1] - low[1]) * 0.55 + length * 2, headingAt(track, 0).speed || here.speed);
      }
      trails.needsUpdate = true;
      if (now.weather) layers?.set(now.weather);
      for (let i = 0; i < LAMPS; i += 1) {
        const lamp = now.lamps?.[i];
        uniforms.uLamp.value[i]!.set(...(lamp?.at ?? [0, 0, 0] as V3), lamp?.reach ?? 0);
        uniforms.uLampColor.value[i]!.set(...(lamp?.color ?? [0, 0, 0] as V3));
      }
    },
    dispose() { geometry.dispose(); material.dispose(); chop.dispose(); trails.dispose(); layers?.uniforms.uPuff.value.dispose(); for (const one of bows) one.dispose(); },
  };
}

/** 白水的颜色，和海面上的白沫同一套光 */
const WHITE_GLSL = /* glsl */ `
vec3 whiteWater(float sunny){ return vec3(.78, .825, .84)*(uSunColor*sunny*.5 + (uZenith*1.5 + uHorizon*.55)*.8); }
`;

/**
 * 一条船的船头浪：贴着船身翻起来的一道白浪（一张皮），加上甩出去的水花和水雾（一片片朝着镜头的小方块）。
 * 哪一刻甩出多少，由那一刻的船速和船头扎进浪里多深算出来，所以跳到任意一帧都一样。
 */
function createBow(stage: Stage, swell: Swell, sea: Record<string, {value: unknown}>, which: number) {
  const {three} = stage;
  const [ALONG, ACROSS, DROPS, STEP, KEPT] = [56, 12, 4200, 0.1, 40];
  const uniforms = {...sea, uStem: {value: new three.Vector4()}, uHull: {value: new three.Vector4()}, uSide: {value: new three.Vector2(1, 1)}, uTall: {value: 720}};
  const shared = `${AIR_GLSL} ${WHITE_GLSL} uniform sampler2D uNoise; uniform vec4 uStem; uniform vec4 uHull; uniform vec2 uSide;`;   // uStem：船头 x、z 和朝向；uHull：浪多高、船长、船宽、多尖；uSide：左右两边各晒到多少太阳

  // ---- 翻起来的那道浪。x 沿船身，y 从船身往外，z 是哪一边
  const spots: number[] = [], faces: number[] = [];
  for (const side of [-1, 1]) for (let i = 0; i <= ALONG; i += 1) for (let j = 0; j <= ACROSS; j += 1) spots.push(i / ALONG, j / ACROSS, side);
  for (let k = 0; k < 2; k += 1) for (let i = 0; i < ALONG; i += 1) for (let j = 0; j < ACROSS; j += 1) { const a = k * (ALONG + 1) * (ACROSS + 1) + i * (ACROSS + 1) + j, b = a + ACROSS + 1; faces.push(a, b, a + 1, b, b + 1, a + 1); }
  const skin = new three.BufferGeometry();
  skin.setAttribute('position', new three.Float32BufferAttribute(spots, 3));
  skin.setIndex(faces);
  const curl = new three.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, side: three.DoubleSide,
    vertexShader: /* glsl */ `
      ${shared} ${swell.glsl}
      varying vec3 vWorld; varying vec3 vOut; varying vec4 vAt; varying float vSun;
      vec3 crest(vec2 at, float side, out vec2 far){
        float H = uHull.x, q = at.x*at.x*min(H*15., uHull.y*.4) - H*.12, back = max(q, 0.)/H;
        float half_ = uHull.z*.5*pow(clamp(q/(uHull.y*.3), 1e-4, 1.), uHull.w);
        vec2 way = uStem.zw, off = vec2(-way.y, way.x)*side, root = uStem.xy - way*q + off*half_;
        float run = dot(root, way);                                                 // 水从船边流过去，花纹跟着水走，不跟船走
        float lump = textureLod(uNoise, vec2(run/(H*13.), side*.31 + float(${which})*.17), 0.).g, chop = textureLod(uNoise, vec2(run/(H*4.1), at.y*.21 + side*.13), 0.).g;
        float tall = H*(.12 + .88*smoothstep(-.1, 1., back))*exp(-back/6.5)*(.5 + 1.*lump);
        float v = at.y, lift = pow(1. - smoothstep(.16, 1., v), 1.35)*(.8 + .2*smoothstep(0., .18, v));
        vec2 base = root + off*(v*(H*1.35 + .17*max(q, 0.))*(.7 + .6*lump) - H*.05 + H*.3*exp(-back*.9));                   // 船头往前倾，浪从尖上起就要往外让一点，不然埋在船壳里
        base -= swellAt(base, .7).xz;                                               // 浪会把水面横着推，先倒推回去，才贴着船
        vec3 o = swellAt(base, .7);
        far = vec2(q, half_);
        return vec3(base.x + o.x, o.y - .04*H + tall*lift*(.72 + .56*chop), base.y + o.z);
      }
      void main(){
        vec2 far, none;
        vWorld = crest(position.xy, position.z, far);
        vec3 a = crest(position.xy + vec2(.02, 0.), position.z, none) - vWorld, b = crest(position.xy + vec2(0., .06), position.z, none) - vWorld;
        vOut = cross(a, b)*position.z; if (vOut.y < 0.) vOut = -vOut;
        vAt = vec4(position.xy, far.x/uHull.x, dot(vWorld.xz, uStem.zw));
        vSun = position.z > 0. ? uSide.y : uSide.x;
        gl_Position = projectionMatrix*viewMatrix*vec4(vWorld, 1.);
      }`,
    fragmentShader: /* glsl */ `
      ${shared}
      varying vec3 vWorld; varying vec3 vOut; varying vec4 vAt; varying float vSun;
      void main(){
        float H = uHull.x, rise = vWorld.y/H;
        vec2 p = vec2(vAt.w, (vAt.y*1.6 + rise*.7)*H);
        vec4 big = texture2D(uNoise, p/(H*4.7)), mid = texture2D(uNoise, p/(H*1.7) + .37), fine = texture2D(uNoise, p*vec2(1., .55)/(H*.55) + .11);
        float body = 1. - smoothstep(.45, 1., vAt.y + (big.g - .5)*.7), tail = (1. - smoothstep(.35, 1., vAt.x + (big.r - .5)*.4))*smoothstep(-.12, .03, vAt.z);
        float lace = big.g*.34 + mid.b*.33 + fine.b*.33;
        float foam = smoothstep(.62 - .42*body, .8 - .3*body, lace + .12*body);
        vec3 n = normalize(vOut + vec3(mid.g - .5, .2, fine.g - .5)*length(vOut)*1.3), view = normalize(cameraPosition - vWorld);
        float light = max(dot(n, uSun), 0.)*.75 + .25 + .5*pow(max(dot(-view, uSun), 0.), 3.);                                   // 逆着光看，薄的地方透亮
        vec3 color = whiteWater(light*vSun*1.5)*(.3 + 1.05*lace + .3*(fine.g - .3));
        vec3 glass = vec3(.035, .15, .165)*(uSunColor*vSun*.6 + uZenith*1.5 + uHorizon*.6) + skyColor(reflect(-view, n))*.12;     // 还没碎的水是青绿的
        float alpha = body*tail*max(foam, .5*smoothstep(.2, .7, body));
        gl_FragColor = vec4(throughAir(mix(glass, color, foam), cameraPosition, vWorld), clamp(alpha, 0., 1.));
      }`,
  });
  const roll = new three.Mesh(skin, curl);

  // ---- 水花和水雾
  const random = seededRandom(stage.seed + 53 + which);
  const picks = Float32Array.from({length: DROPS * 4}, random);
  const cloud = new three.InstancedBufferGeometry();
  cloud.setAttribute('position', new three.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  cloud.setIndex([0, 1, 2, 0, 2, 3]);
  const [at, go] = [new three.InstancedBufferAttribute(new Float32Array(DROPS * 4), 4), new three.InstancedBufferAttribute(new Float32Array(DROPS * 4), 4)];
  cloud.setAttribute('aAt', at);
  cloud.setAttribute('aGo', go);
  cloud.setAttribute('aPick', new three.InstancedBufferAttribute(picks, 4));
  cloud.instanceCount = DROPS;
  const dust = new three.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false,
    vertexShader: /* glsl */ `
      ${shared} uniform float uTall;
      attribute vec4 aAt; attribute vec4 aGo; attribute vec4 aPick;
      varying vec2 vSpot; varying vec3 vWorld; varying vec4 vPick; varying vec2 vShow;
      void main(){
        // 飞得越快拉得越长；小于一个像素的不再缩小，改成变淡，才不会一闪一闪
        vec4 here = viewMatrix*vec4(aAt.xyz, 1.); vec2 slide = (viewMatrix*vec4(aGo.xyz, 0.)).xy; float fast = length(slide);
        float pixel = -here.z*2./(projectionMatrix[1][1]*uTall), size = max(aAt.w, pixel*.8);
        vec2 along = fast > .01 ? slide/fast : vec2(0., 1.); bool mist = aPick.x < .34;
        vec2 span = mist ? vec2(size) : vec2(size*.62, size*.62 + min(fast*.026, size*4.));
        here.xy += along*position.y*span.y + vec2(along.y, -along.x)*position.x*span.x;
        vSpot = position.xy; vPick = aPick; vWorld = aAt.xyz;
        vShow = vec2(aGo.w*pow(aAt.w/size, 2.)*smoothstep(0., 1.5 + aAt.w, -here.z), dot(aAt.xz - uStem.xy, vec2(-uStem.w, uStem.z)) > 0. ? uSide.y : uSide.x);
        gl_Position = projectionMatrix*here;
      }`,
    fragmentShader: /* glsl */ `
      ${shared}
      varying vec2 vSpot; varying vec3 vWorld; varying vec4 vPick; varying vec2 vShow;
      void main(){
        float r = length(vSpot); bool mist = vPick.x < .34;
        vec4 grain = texture2D(uNoise, vSpot*(mist ? .16 : .11) + vPick.yz*9.), bits = texture2D(uNoise, vSpot*.34 + vPick.zw*7.);
        float a = mist ? exp(-r*r*3.)*smoothstep(1., .7, r)*smoothstep(.3, .8, grain.g*.6 + grain.b*.4)*1.2 : smoothstep(.0, .14, grain.g*.4 + bits.b*.6 - .36 - .4*r*r);
        a *= vShow.x; if (a < .004) discard;
        vec3 ray = normalize(vWorld - cameraPosition);
        vec3 color = whiteWater(vShow.y*(.55 + .75*vPick.y + 1.6*pow(max(dot(ray, uSun), 0.), 4.)))*(mist ? .85 + .3*grain.g : .5 + .9*bits.g);
        gl_FragColor = vec4(throughAir(color, cameraPosition, vWorld), min(a, 1.));
      }`,
  });
  const drops = new three.Mesh(cloud, dust);
  drops.onBeforeRender = renderer => { uniforms.uTall.value = renderer.getRenderTarget()?.height ?? 720; };
  roll.renderOrder = 2;
  drops.renderOrder = 3;
  roll.frustumCulled = drops.frustumCulled = false;
  /** 第 i 粒第 k 次甩出去时掷的骰子 */
  const roll01 = (i: number, k: number, salt: number) => { let h = Math.imul(i + 1, 0x9e3779b1) ^ Math.imul(k + 7919, 0x85ebca6b) ^ Math.imul(salt + 3, 0xc2b2ae35); h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h = Math.imul(h ^ (h >>> 12), 0x297a2d39); return ((h ^ (h >>> 15)) >>> 0) / 4294967296; };
  return {
    meshes: [roll, drops],
    /** 还回这一刻船头浪有多高，米 */
    update(boat: Boat | undefined, t: number) {
      const size = boat ? (speed: number) => Math.min(speed * speed * 0.028, boat.beam * 0.28) * (boat.spray ?? 1) : () => 0;
      const here = boat && headingAt(boat.track, t), H = here ? size(here.speed) : 0;
      roll.visible = drops.visible = H > 0.02;
      if (!boat || !here || H <= 0.02) return 0;
      const {track, length, beam, entry = 0.5} = boat;
      uniforms.uStem.value.set(here.x + (here.dx * length) / 2, here.z + (here.dz * length) / 2, here.dx, here.dz);
      uniforms.uHull.value.set(H, length, beam, entry);
      const sun = stage.air.uniforms.uSun.value, across = (sun.z * here.dx - sun.x * here.dz) / Math.max(Math.hypot(sun.x, sun.z), 1e-6);   // 太阳从哪边来，另一边在船的影子里
      uniforms.uSide.value.set(clamp01(0.75 - across * 1.2), clamp01(0.75 + across * 1.2));
      // 前几秒船头在哪、那里的水有多高、正在往水里扎多猛
      const first = Math.floor(t / STEP) - KEPT + 1;
      const past = Array.from({length: KEPT + 1}, (_, k) => {
        const when = (first + k) * STEP, pose = headingAt(track, when), [x, z] = [pose.x + (pose.dx * length) / 2, pose.z + (pose.dz * length) / 2];
        const slap = (s: number) => swell.heightAt(x, z, s) - swell.heightAt(x, z, s, length * 0.22);
        return {x, z, dx: pose.dx, dz: pose.dz, speed: pose.speed, high: swell.heightAt(x, z, when), rise: size(pose.speed), wild: 0.45 + 2.2 * clamp01(0.5 * slap(when) + 0.45 * (slap(when + 0.2) - slap(when - 0.2)) / 0.4 + 0.12)};
      });
      for (let i = 0; i < DROPS; i += 1) {
        at.setXYZW(i, 0, -999, 0, 0);
        go.setXYZW(i, 0, 0, 0, 0);
        const mist = picks[i * 4]! < 0.34, life = (mist ? 1.7 : 1.15) * Math.min(1.5, Math.sqrt(H) * 0.7 + 0.35) * (0.7 + 0.6 * picks[i * 4 + 1]!);
        const turn = Math.floor(t / life + picks[i * 4 + 2]!), born = (turn - picks[i * 4 + 2]!) * life, age = t - born;
        const p = past[Math.max(0, Math.min(KEPT, Math.round(born / STEP) - first))]!, late = born - (Math.round(born / STEP) * STEP);
        const [a, b, c, d, e] = [0, 1, 2, 3, 4].map(salt => roll01(i, turn, salt)) as [number, number, number, number, number];
        if (p.rise < 0.02 || a > 0.35 + p.wild * 0.5) continue;                       // 浪没打上来的时候少甩一些
        const side = i % 2 ? 1 : -1, q = p.rise * (0.1 + 7 * b ** 1.7), fall = Math.exp(-q / (6 * p.rise)), hard = Math.sqrt(p.rise);
        const outward = halfBeam(q, {length, beam, entry}) + p.rise * (0.25 + 0.8 * c), up = hard * (1 + 3.6 * d * d * Math.min(1.6, p.wild)) * (0.35 + 0.65 * fall) * (mist ? 0.6 : 1), out = hard * (0.9 + 2.6 * e) * (0.4 + 0.6 * fall), ahead = p.speed * (0.1 + 0.32 * fall * c);
        const drag = mist ? 1.5 : 0.35, slow = (1 - Math.exp(-drag * age)) / drag, keep = Math.exp(-drag * age), g = mist ? 2.6 : 9.8;
        const [sx, sz] = [-p.dz * side, p.dx * side], [vx, vz] = [sx * out + p.dx * ahead, sz * out + p.dz * ahead];
        const x = p.x + p.dx * p.speed * late - p.dx * q + sx * outward + vx * slow, z = p.z + p.dz * p.speed * late - p.dz * q + sz * outward + vz * slow;
        const y = p.high + p.rise * (0.25 + 0.75 * fall * roll01(i, turn, 5)) + up * slow - (g * age * age) / 2;
        if (y < p.high - 0.35 * p.rise - 0.2) continue;
        const u = age / life, grown = mist ? p.rise * (0.35 + 0.75 * picks[i * 4 + 3]!) * (0.6 + 1.2 * u) : Math.min(0.3, 0.04 + 0.1 * hard) * (0.18 + 0.6 * picks[i * 4 + 3]! ** 5) * (1 + 0.7 * u);
        at.setXYZW(i, x, y, z, grown);
        go.setXYZW(i, vx * keep, up * keep - g * age, vz * keep, (mist ? 0.11 : 0.95) * Math.min(1, age * 14) * (1 - u) ** 0.7);
      }
      at.needsUpdate = go.needsUpdate = true;
      return H;
    },
    dispose() { skin.dispose(); cloud.dispose(); curl.dispose(); dust.dispose(); },
  };
}
