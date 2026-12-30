/**
 * 所有物体共用的光、雾、天空和噪声。
 *
 * 每样东西都从这里取天空颜色和空气颜色，所以整片的光是一致的，
 * 改 lightAt 返回的天光，全场景一起变。
 */
import type * as THREE from 'three';
import type {AirSettings, Light, V3} from './types';
import {createLamps} from './lamps';
import {mix3, seededRandom} from './maths';

type Three = typeof THREE;

export type Air = ReturnType<typeof createAir>;

const soft = new WeakMap<object, boolean>();
/** 要不要省着画：画面小（网页里的预览），或者这台机器没有显卡，全靠处理器算 */
export function sparing(renderer: THREE.WebGLRenderer, height: number) {
  if (!soft.has(renderer)) {
    const gl = renderer.getContext(), info = gl.getExtension('WEBGL_debug_renderer_info');
    soft.set(renderer, !!info && /SwiftShader|llvmpipe/i.test(String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL))));
  }
  return height < 700 || soft.get(renderer)!;
}

/** 一组共享的 uniform。多个材质引用同一份对象，每帧只更新一次。 */
export function createAir(three: Three, settings: AirSettings = {haze: 0, veil: 0, disc: 0, stars: 0}, lit = false) {
  /** 只有写了 lampsAt 的片子才有 */
  const lamps = lit ? createLamps(three) : undefined;
  const uniforms = {
    ...lamps?.uniforms,
    uSun: {value: new three.Vector3()},
    uSunColor: {value: new three.Vector3()},
    uZenith: {value: new three.Vector3()},
    uHorizon: {value: new three.Vector3()},
    uGlow: {value: new three.Vector3()},
    uBounce: {value: new three.Vector3()},   // 地面什么颜色。第一个数是负的，就用影子范围里那块地面自己的，见 solids.ts 的 fromGround
    uSkyShade: {value: new three.Vector3(-1)}, uSkyMid: {value: new three.Vector3(-1)},   // 影子里的颜色、天边往上那条浅带。第一个数是负的就是没写
    /** 哪一种（1 树叶，2 窗格）、多大、挡几成、边多软；往右、往上挪多少，转多少 */
    uGobo: {value: new three.Vector4()}, uGoboAt: {value: new three.Vector4()}, uGoboFace: {value: new three.Vector3()},
    uFog: {value: 0},
    uTime: {value: 0},
    /** x：正在画倒影；y：镜面高度 */
    uMirror: {value: new three.Vector2()},
    uAir: {value: new three.Vector4(settings.haze, settings.veil, settings.disc, settings.stars)},
    uAirThick: {value: settings.thick ?? 0}, uSkyClouds: {value: settings.clouds ?? 0},
  };
  const backdrops: THREE.Object3D[] = [];
  return {
    uniforms, lamps,
    backdrops,
    /** 登记背景。它要一直跟着镜头，走多远都碰不到 */
    backdrop(object: THREE.Object3D) { backdrops.push(object); },
    follow(eye: THREE.Vector3) {
      for (const object of backdrops) {
        object.position.copy(eye);
        object.updateMatrixWorld();
      }
    },
    update(light: Light, time: number) {
      uniforms.uSun.value.set(...light.sun);
      uniforms.uSunColor.value.set(...light.sunColor);
      uniforms.uZenith.value.set(...light.zenith);
      uniforms.uHorizon.value.set(...light.horizon);
      uniforms.uGlow.value.set(...light.glow);
      const {bounce, shade, mid, gobo} = light, none: V3 = [-1, 0, 0];
      uniforms.uBounce.value.set(...(bounce ?? none));
      uniforms.uSkyShade.value.set(...(shade ?? (mid ? mix3(light.zenith, mid, 0.5) : none)));
      uniforms.uSkyMid.value.set(...(mid ?? none));
      if (gobo) {
        uniforms.uGobo.value.set(gobo.by === 'window' ? 2 : 1, gobo.size, gobo.much ?? 0.7, gobo.soft ?? (gobo.by === 'window' ? 0.05 : 0.35));
        uniforms.uGoboAt.value.set(gobo.at?.[0] ?? 0, gobo.at?.[1] ?? 0, ((gobo.turn ?? 0) * Math.PI) / 180, gobo.wall ?? 1.6);
        uniforms.uGoboFace.value.set(...(gobo.face ?? [0, 0, 0])).normalize();
      } else uniforms.uGobo.value.x = 0;
      uniforms.uFog.value = light.fog;
      uniforms.uTime.value = time;
      const {haze, veil, disc, stars, thick = 0, clouds = 0} = {...settings, ...light.air};
      uniforms.uAir.value.set(haze, veil, disc, stars);
      uniforms.uAirThick.value = thick;
      uniforms.uSkyClouds.value = clouds;
    },
  };
}

export const AIR_GLSL = /* glsl */ `
uniform vec3 uSun; uniform vec3 uSunColor; uniform vec3 uZenith; uniform vec3 uHorizon; uniform vec3 uGlow; uniform vec3 uBounce; uniform vec3 uSkyShade; uniform vec3 uSkyMid;
uniform float uFog; uniform float uTime; uniform vec2 uMirror; uniform vec4 uAir; uniform float uAirThick; // uAir：能见度、薄云、日轮、星星
/** 朝某个方向看到的天空底色（不含日轮和云） */
vec3 skyColor(vec3 d){
  float up = max(d.y, 0.);
  float toSun = max(dot(d, uSun), 0.);
  vec3 c = mix(uZenith, uHorizon, exp(-up*4.2));
  c += uHorizon*.35*exp(-up*16.);
  // 太阳周围暖，背向太阳的天边偏冷
  float around = .5 + .5*dot(normalize(d.xz + 1e-5), normalize(uSun.xz + 1e-5));
  c = mix(c*vec3(.72,.86,1.12), c, around);
  if (uSkyMid.x >= 0.) c = mix(mix(uHorizon, uSkyMid, smoothstep(0., .17, up)), uZenith, smoothstep(.08, .75, up));   // 写了 mid：天边、浅带、头顶三段
  c += uGlow*(.34*pow(toSun, 5.)*exp(-up*3.) + .42*pow(toSun, 40.) + .6*pow(toSun, 420.));
  return c;
}
/** 平放着、朝天的面接到多少天光 */
vec3 skyDown(){ return uSkyShade.x >= 0. ? uSkyShade : uZenith*4.2 + uHorizon*.9; }
/** 写了 shade 时，一个面看得见几成天，剩下几成看见的是地。立着的墙大半映着天，影子才是冷的 */
float skyShare(float y){ return smoothstep(-1.2, .6, y); }
/** 朝着 n 的面接到的环境光：头顶的天光，从侧面擦过来的天边 */
vec3 skyOn(vec3 n){
  if (uSkyShade.x >= 0.) return uSkyShade*skyShare(n.y) + uHorizon*.07*max(-dot(n.xz, normalize(uSun.xz + 1e-5)), 0.);   // 背着太阳的面，对面亮着的天边给它一点暖光
  return (uZenith*4.2 + uHorizon*.9)*max(.42 + .58*n.y, .03)
    + (uHorizon*.55 + uGlow*.3)*max(dot(n, normalize(vec3(uSun.x, .12, uSun.z)))*.7 + .3, 0.);
}
/** 空气本身的颜色。俯视时不能把天边的太阳光晕照搬过来，否则地面上会竖着一道光柱 */
vec3 airColor(vec3 d){
  float toSun = max(dot(d, uSun), 0.);
  float around = .5 + .5*dot(normalize(d.xz + 1e-5), normalize(uSun.xz + 1e-5));
  vec3 c = mix(uZenith, uHorizon, .8);
  c = mix(c*vec3(.72,.86,1.12), c, around);
  return c + uGlow*(.3*pow(toSun, 5.) + .3*pow(toSun, 40.));
}
/** 空气透视：越远越接近天边的颜色；低处的雾更浓 */
vec3 throughAir(vec3 color, vec3 eye, vec3 p){
  vec3 ray = p - eye;
  float far = length(ray);
  vec3 d = ray/max(far, 1e-4);
  float k = .42;
  float climb = abs(d.y) < 1e-3 ? 1e-3 : d.y;
  float low = uFog*exp(-max(eye.y, 0.)*k)*(1. - exp(-climb*k*far))/(climb*k);
  float haze = uAir.x*far;
  if (uAirThick > 0.) {
    float a = max(eye.y, 0.)/uAirThick, b = max(p.y, 0.)/uAirThick, rise = b - a;
    haze = haze*((abs(rise) < 1e-3 ? exp(-a) : (exp(-a) - exp(-b))/rise) + .02);   // .02 是高处也有的一点点霾
  }
  float keep = exp(-max(low, 0.) - haze);
  // 望向天边时，远处要化进天空本身的颜色，海天之间才没有一条生硬的线
  vec3 air = mix(airColor(d)*vec3(.86,.93,1.), skyColor(normalize(vec3(d.x, max(d.y, .004), d.z))), exp(-max(abs(d.y) - .03, 0.)*13.)); // 留出 .03，是因为站得高时水面边缘会略低于天边
  return mix(air, color, keep);
}
`;

/** 太阳先穿过树叶、窗格再照进来，见 types.ts 的 gobo。接在 AIR_GLSL 和 DETAIL_GLSL 后面，主光乘上 throughGobo(vWorld) */
export const GOBO_GLSL = /* glsl */ `
uniform vec4 uGobo; uniform vec4 uGoboAt; uniform vec3 uGoboFace;   // uGoboAt：往右、往上挪多少，转多少，两扇窗隔多宽的墙；uGoboFace：窗开在朝哪边的墙上，全零是正对着光
/** 一层光斑：一格一个，大小、位置、摇晃的快慢各不相同 */
float goboSpots(vec2 q, float soft){
  vec2 cell = floor(q);
  float dark = 1.;
  for (int i = 0; i < 4; i++) {
    vec2 at = cell + vec2(float(i & 1), float(i >> 1));
    vec3 d = dice(at);
    at += (d.xy - .5)*.5 + .05*sin(uTime*(.7 + d.yz) + d.zx*6.28);
    float r = (.16 + .3*d.z)*(1. + .12*sin(uTime*(1.3 + d.x) + d.y*6.28));
    dark *= smoothstep(r*(1. - soft), r*(1. + soft), length(q - at));
  }
  return 1. - dark;
}
/** 太阳穿过树叶、窗格以后还剩几成。没写 gobo 就是 1。乘在 sunlight() 上 */
float throughGobo(vec3 p){
  if (uGobo.x < .5) return 1.;
  vec3 wall = uSun;
  if (dot(uGoboFace, uGoboFace) > 0.) { wall = uGoboFace; float in_ = dot(uSun, wall); p -= uSun*dot(p, wall)/(in_ < 0. ? min(in_, -.05) : max(in_, .05)); }   // 迎着光退回到那面墙上
  vec3 across = normalize(cross(vec3(0., 1., 1e-3), wall)), above = cross(wall, across);   // 对着窗看过去的左右、上下
  vec2 q = vec2(dot(p, across), dot(p, above)) - uGoboAt.xy;
  float c = cos(uGoboAt.z), s = sin(uGoboAt.z), lit, soft = uGobo.w;
  q = vec2(c*q.x + s*q.y, c*q.y - s*q.x)/uGobo.y;
  vec2 step_ = fwidth(q);
  float grid = max(step_.x, step_.y);   // 一个像素跨几格。远处细过像素的，化成平均的亮度，才不会闪
  if (uGobo.x > 1.5) {
    // 一排窗，每扇两格宽、三格高，隔一段墙再来一扇。照着原点的是中间那扇的正中。没有墙就是一整面玻璃，窗棂一直排下去
    soft = max(soft, grid);
    float each = 2. + uGoboAt.w; q.x = mod(q.x + each*.5, each) - each*.5;
    q.y /= 1.3;
    vec2 bar = abs(fract(q + vec2(.5, 0.)) - .5), open = smoothstep(vec2(.04 - soft), vec2(.04 + soft), uGoboAt.w > 0. ? min(bar, vec2(1., 1.5) - abs(q)) : bar);   // 离最近一根窗棂多远，出了窗是负的
    lit = open.x*open.y;
  } else {
    // 大片的疏密，上面是一个个圆光斑：叶子的缝再小，漏下来的也是太阳的样子
    float thin = goboSpots(q*.21 + 3., 1.);
    lit = max(goboSpots(q, soft)*(.45 + .55*thin), max(goboSpots(q*2.3 + 9., soft)*.8, thin*.35));
    lit = mix(lit, .5, smoothstep(.2, .7, grid));
  }
  return 1. - uGobo.z*(1. - lit);
}
`;

/** 每格掷一次骰子：三个互不相干的数，0 到 1。cell 是格子号，传取整以后的数，正负都行；只要一个就取 .x */
export const DICE_GLSL = /* glsl */ `
/** 用整数算，哪种显卡、软件画都一个数。fract(sin(...)) 各家算得不一样，同一块砖换台机器就换了深浅 */
vec3 dice(vec3 cell){
  uvec3 v = uvec3(ivec3(floor(cell + .5)))*1664525u + 1013904223u;
  v.x += v.y*v.z; v.y += v.z*v.x; v.z += v.x*v.y;
  v ^= v >> 16u;
  v.x += v.y*v.z; v.y += v.z*v.x; v.z += v.x*v.y;
  return vec3(v >> 8u)/16777216.;
}
vec3 dice(vec2 cell){ return dice(vec3(cell, 0.)); }
vec3 dice(float cell){ return dice(vec3(cell, 0., 0.)); }
`;

/** 自己写的花纹远看会闪、会爬。这两个函数让它细过一个像素时自己化成平均的颜色，solids 和 floor 的 surface 里直接用，dice 也是 */
export const DETAIL_GLSL = /* glsl */ `
${DICE_GLSL}
/** 这处花纹还看不看得清：1 看得清，0 已经细过像素。p 的单位是「一格」，要传取小数之前的。albedo = mix(平均色, 花纹, fadeDetail(p)) */
float fadeDetail(vec3 p){ vec3 dx = dFdx(p), dy = dFdy(p); return 1. - smoothstep(.25, .7, sqrt(max(dot(dx, dx), dot(dy, dy)))); }
float fadeDetail(vec2 p){ return fadeDetail(vec3(p, 0.)); }
float fadeDetail(float p){ return fadeDetail(vec3(p, 0., 0.)); }
/** 一条条的花纹：每格开头 width 那么宽是 1，其余是 0。边缘不起锯齿，太远时就是 width */
float stripe(float x, float width){
  float f = max(fwidth(x), 1e-5), a = fract(x) - f*.5, b = a + f;
  return (floor(b)*width + min(fract(b), width) - floor(a)*width - min(fract(a), width))/f;
}
`;

/** 四个通道各是一种无缝噪声。r 大块、g 中块、b 细碎、a 用于水波高度 */
export function createNoiseTexture(three: Three, seed: number) {
  const size = 256;
  const data = new Uint8Array(size * size * 4);
  const random = seededRandom(seed);
  const layer = (cells: number) => {
    const grid = Float32Array.from({length: cells * cells}, () => random());
    return (x: number, y: number) => {
      const fx = (x / size) * cells;
      const fy = (y / size) * cells;
      const ix = Math.floor(fx);
      const iy = Math.floor(fy);
      const u = fx - ix;
      const v = fy - iy;
      const a = u * u * (3 - 2 * u);
      const b = v * v * (3 - 2 * v);
      const g = (i: number, j: number) => grid[((iy + j) % cells) * cells + ((ix + i) % cells)]!;
      return (g(0, 0) * (1 - a) + g(1, 0) * a) * (1 - b) + (g(0, 1) * (1 - a) + g(1, 1) * a) * b;
    };
  };
  const stack = (cells: number, octaves: number) => {
    const layers = Array.from({length: octaves}, (_, i) => layer(cells * 2 ** i));
    const sum = layers.reduce((total, _, i) => total + 0.55 ** i, 0);
    return (x: number, y: number) => layers.reduce((total, one, i) => total + one(x, y) * 0.55 ** i, 0) / sum;
  };
  const channels = [stack(4, 5), stack(8, 5), stack(32, 3), stack(10, 4)];
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      for (let c = 0; c < 4; c += 1) {
        // 拉开对比，噪声平均后会挤在中间
        const value = (channels[c]!(x, y) - 0.5) * 1.9 + 0.5;
        data[(y * size + x) * 4 + c] = Math.min(255, Math.max(0, value * 255));
      }
    }
  }
  const texture = new three.DataTexture(data, size, size, three.RGBAFormat);
  texture.wrapS = texture.wrapT = three.RepeatWrapping;
  texture.magFilter = three.LinearFilter;
  texture.minFilter = three.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

/** 坡度贴图里 0 到 1 对应的坡度范围 */
export const SLOPE_RANGE = 48;

/** 噪声 g 通道往两个方向各有多陡。起伏的法线从这里取，画面才平滑；在屏幕上现算会出锯齿和颗粒 */
export function createSlopeTexture(three: Three, noise: THREE.DataTexture) {
  const size = noise.image.width;
  const from = noise.image.data as Uint8Array;
  const height = (x: number, y: number) => from[(((y + size) % size) * size + ((x + size) % size)) * 4 + 1]! / 255;
  const pack = (rise: number) => Math.min(255, Math.max(0, ((rise * size) / 2 / SLOPE_RANGE + 0.5) * 255));
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const i = (y * size + x) * 4;
      data[i] = pack(height(x + 1, y) - height(x - 1, y));
      data[i + 1] = pack(height(x, y + 1) - height(x, y - 1));
      data[i + 3] = 255;
    }
  }
  const texture = new three.DataTexture(data, size, size, three.RGBAFormat);
  texture.wrapS = texture.wrapT = three.RepeatWrapping;
  texture.magFilter = three.LinearFilter;
  texture.minFilter = three.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

/** 水波的法线图：几十道方向略散的正弦波叠出来，天然无缝 */
export function createWaveTexture(three: Three, seed: number) {
  const size = 256;
  const random = seededRandom(seed);
  const waves = Array.from({length: 34}, () => {
    const length = 2 + Math.pow(random(), 1.8) * 26;
    const angle = (random() - 0.5) * 2.6 + Math.PI / 2;
    const kx = Math.round(Math.cos(angle) * length);
    const ky = Math.round(Math.sin(angle) * length) || 1;
    return {kx, ky, phase: random() * Math.PI * 2, height: 1 / Math.hypot(kx, ky) ** 1.15};
  });
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let sx = 0;
      let sy = 0;
      for (const wave of waves) {
        const c = Math.cos((wave.kx * x + wave.ky * y) / size * Math.PI * 2 + wave.phase) * wave.height;
        sx += c * wave.kx;
        sy += c * wave.ky;
      }
      const i = (y * size + x) * 4;
      data[i] = Math.min(255, Math.max(0, 128 + sx * 19));
      data[i + 1] = Math.min(255, Math.max(0, 128 + sy * 19));
      data[i + 2] = 255;
      data[i + 3] = 255;
    }
  }
  const texture = new three.DataTexture(data, size, size, three.RGBAFormat);
  texture.wrapS = texture.wrapT = three.RepeatWrapping;
  texture.magFilter = three.LinearFilter;
  texture.minFilter = three.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}
