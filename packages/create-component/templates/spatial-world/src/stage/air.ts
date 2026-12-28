/**
 * 所有物体共用的光、雾、天空和噪声。
 *
 * 每样东西都从这里取天空颜色和空气颜色，所以整片的光是一致的，
 * 改 lightAt 返回的天光，全场景一起变。
 */
import type * as THREE from 'three';
import type {AirSettings, Light} from './types';
import {createLamps} from './lamps';
import {seededRandom} from './maths';

type Three = typeof THREE;

export type Air = ReturnType<typeof createAir>;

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
    uFog: {value: 0},
    uTime: {value: 0},
    /** x：正在画倒影；y：镜面高度 */
    uMirror: {value: new three.Vector2()},
    uAir: {value: new three.Vector4(settings.haze, settings.veil, settings.disc, settings.stars)},
    uAirThick: {value: settings.thick ?? 0},
  };
  const backdrops: THREE.Object3D[] = [];
  return {
    uniforms, lamps,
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
      uniforms.uFog.value = light.fog;
      uniforms.uTime.value = time;
      const {haze, veil, disc, stars, thick = 0} = {...settings, ...light.air};
      uniforms.uAir.value.set(haze, veil, disc, stars);
      uniforms.uAirThick.value = thick;
    },
  };
}

export const AIR_GLSL = /* glsl */ `
uniform vec3 uSun; uniform vec3 uSunColor; uniform vec3 uZenith; uniform vec3 uHorizon; uniform vec3 uGlow;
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
  c += uGlow*(.34*pow(toSun, 5.)*exp(-up*3.) + .42*pow(toSun, 40.) + .6*pow(toSun, 420.));
  return c;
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
