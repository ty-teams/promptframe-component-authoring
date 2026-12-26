/**
 * 体积云：沿视线一步步走进云里，累积每一步的亮度和遮挡。换题材时可以拿去当烟、雾团用。
 * `stage/billow.ts` 也用这里的噪声 createCloudNoise，别删。
 *
 * 云的形状只由「离云中心的相对位置」决定，开场和收尾各有一个云中心，
 * 所以把镜头放到同样的相对位置，就能得到同一个构图。
 */
import type * as THREE from 'three';
import {seededRandom} from '../../stage/maths';

/** 无缝的三维噪声。r 是大团块，g 是小碎块。 */
export function createCloudNoise(three: typeof THREE, seed: number) {
  const size = 48;
  const random = seededRandom(seed + 77);
  // 细胞噪声取反，得到一团一团的鼓包，云的「花椰菜」感来自这里
  const cells = (count: number) => {
    const points = Float32Array.from({length: count ** 3 * 3}, () => random());
    return (x: number, y: number, z: number) => {
      const fx = x * count;
      const fy = y * count;
      const fz = z * count;
      const ix = Math.floor(fx);
      const iy = Math.floor(fy);
      const iz = Math.floor(fz);
      let nearest = 9;
      for (let k = -1; k <= 1; k += 1) {
        for (let j = -1; j <= 1; j += 1) {
          for (let i = -1; i <= 1; i += 1) {
            const a = (((iz + k + count) % count) * count + ((iy + j + count) % count)) * count + ((ix + i + count) % count);
            const dx = ix + i + points[a * 3]! - fx;
            const dy = iy + j + points[a * 3 + 1]! - fy;
            const dz = iz + k + points[a * 3 + 2]! - fz;
            nearest = Math.min(nearest, dx * dx + dy * dy + dz * dz);
          }
        }
      }
      return 1 - Math.min(1, Math.sqrt(nearest));
    };
  };
  const big = [cells(3), cells(6), cells(12)];
  const fine = [cells(8), cells(16)];
  const data = new Uint8Array(size ** 3 * 2);
  for (let z = 0, i = 0; z < size; z += 1) {
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1, i += 2) {
        const p = [(x + 0.5) / size, (y + 0.5) / size, (z + 0.5) / size] as const;
        data[i] = 255 * (big[0]!(...p) * 0.58 + big[1]!(...p) * 0.29 + big[2]!(...p) * 0.13);
        data[i + 1] = 255 * (fine[0]!(...p) * 0.65 + fine[1]!(...p) * 0.35);
      }
    }
  }
  const texture = new three.Data3DTexture(data, size, size, size);
  texture.format = three.RGFormat;
  texture.wrapS = texture.wrapT = texture.wrapR = three.RepeatWrapping;
  texture.magFilter = three.LinearFilter;
  texture.minFilter = three.LinearFilter;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return texture;
}

export const CLOUD_GLSL = /* glsl */ `
#define STEPS 44
precision highp sampler3D;
uniform sampler3D uShape; uniform vec3 uCenter; uniform float uDrift; uniform float uGrow;
const float CLOUD_TOP = 7.; const float CLOUD_BOTTOM = -9.;

float cloudDensity(vec3 p, bool fine){
  // 云顶高低起伏：正前方低一些，留出看天边的豁口；两侧高，形成包围
  float hills = texture(uShape, vec3(p.x*.021 + .13, .3, p.z*.021 + .4)).r;
  float valley = exp(-pow((p.x - 1.2)/6.5, 2.))*smoothstep(5., -8., p.z);
  float top = .2 + 9.*(hills - .3) - 2.3*valley - .02*abs(p.z);
  float h = (p.y - CLOUD_BOTTOM)/(top - CLOUD_BOTTOM);
  if (h < 0. || h > 1.05) return 0.;
  float body = smoothstep(0., .22, h)*smoothstep(1.05, .7, h);
  float reach = 1. - smoothstep(34., 62., length(p.xz));
  vec3 q = p + uDrift*vec3(.16, .02, .05);
  float shape = texture(uShape, q*.062).r;
  // 云的下半截疏一些，穿云时能看到一团一团掠过，而不是一片灰
  float cover = body*reach*mix(.35, 1., uGrow)*mix(.74, 1., smoothstep(-5.5, -.5, p.y));
  float d = shape - (1. - cover*.78);
  if (d <= 0.) return 0.;
  if (fine) {
    float detail = texture(uShape, q*.29 + vec3(0., uDrift*.02, 0.)).g;
    float lace = texture(uShape, q*.83).g;
    d -= ((1. - detail)*.2 + (1. - lace)*.07)*(1. - smoothstep(.0, .45, d));
  }
  // 水滴和镜头周围留一个清亮的空腔，主角才看得见
  float room = smoothstep(1.1, 3.6, length(p*vec3(1., 1.25, .8)));
  return max(d, 0.)*room*3.4*uGrow;
}

/** 返回 rgb = 云的颜色，a = 背后画面还能透过来多少 */
vec4 marchVolume(vec3 eye, vec3 ray, float stop, float jitter){
  vec3 o = eye - uCenter;
  // 只走云层那一段
  float a = (CLOUD_TOP - o.y)/ray.y, b = (CLOUD_BOTTOM - o.y)/ray.y;
  // 镜头身边本来就留了空腔，从 .6 起步，把步数省给远处的云，否则云边会出现一道道梳齿纹
  float enter = max(min(a, b), .6), leave = min(max(a, b), min(stop, 95.));
  if (abs(ray.y) < 1e-4) { enter = .6;leave = (o.y < CLOUD_TOP && o.y > CLOUD_BOTTOM) ? min(stop, 95.) : 0.; }
  if (leave <= enter) return vec4(0., 0., 0., 1.);
  float toSun = dot(ray, uSun);
  // 逆光时云边发亮：前向散射强
  float phase = mix(.55/pow(1.25 - .98*toSun, 1.5)*.32, .5, .38);
  // 步长按比例增大：近处细、远处粗
  float ratio = pow(max(leave/enter, 1.0001), 1./float(STEPS));
  float t = enter*mix(1., ratio, jitter);
  vec3 light = vec3(0.); float pass = 1.;
  for (int i = 0; i < STEPS; i++) {
    float step_ = t*(ratio - 1.);
    vec3 p = o + ray*t;
    float d = cloudDensity(p, true);
    if (d > .004) {
      float block = cloudDensity(p + uSun*.5, true)*.6 + cloudDensity(p + uSun*1.5, false)*1.2
                  + cloudDensity(p + uSun*3.6, false)*2.4 + cloudDensity(p + uSun*7.5, false)*3.6;
      float sunny = exp(-block*1.7)*.85 + exp(-block*.35)*.15;
      float high = clamp((p.y + 6.)/9., 0., 1.);
      vec3 sky = mix(uHorizon*.2 + uZenith*.5, uZenith*1.5 + uHorizon*.34, high);
      vec3 glow = uSunColor*sunny*phase*1.25 + sky*(.55 + .45*exp(-d*2.));
      float keep = exp(-d*step_*1.9);
      vec3 seen = mix(glow, airColor(ray), 1. - exp(-t*.013));
      light += pass*(1. - keep)*seen;
      pass *= keep;
      if (pass < .015) { pass = 0.; break; }
    }
    t *= ratio;
    if (t > leave) break;
  }
  return vec4(light, pass);
}
`;
