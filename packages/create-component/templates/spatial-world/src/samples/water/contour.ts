/**
 * 第一处交接：涟漪 → 等高线 → 山。
 *
 * 做法：涟漪和等高线用同一个「相位场」画。相位每加 1 就有一条线。
 *   - 刚落水时，相位只跟离落点的距离有关，画出来是一圈圈圆。
 *   - 山长成后，相位等于海拔除以间隔，画出来是等高线。
 *   - 中间按 front（前沿）从圆场过渡到海拔场，于是每一条线都是连续弯过去的，
 *     没有哪一帧是「圆圈淡出、等高线淡入」。
 * 山面、水面都调用这里的函数，线跨过岸边也接得上。顶点着色器用同一个前沿抬升地面，
 * 所以观众看到的是：涟漪走到哪里，山就从哪里起来。
 */
import type * as THREE from 'three';
import {PALETTE} from './story';
import type {WaterPath} from './path';

export function createContour(three: typeof THREE) {
  const uniforms = {
    uFront: {value: 0},
    uDrown: {value: 0},
    uMaterial: {value: 0},
    uLine: {value: 0},
    uRing: {value: 0},
    uAge: {value: -1},
    uLineColor: {value: new three.Vector3(...PALETTE.line)},
  };
  return {
    uniforms,
    update(timeline: WaterPath, t: number) {
      const land = timeline.landAt(t);
      uniforms.uFront.value = land.front;
      uniforms.uDrown.value = land.drown;
      uniforms.uMaterial.value = land.material;
      uniforms.uLine.value = land.line;
      uniforms.uRing.value = land.ring;
      uniforms.uAge.value = land.age;
    },
  };
}

/** 抬升用的部分，顶点和片元都要用 */
export const GROWTH_GLSL = /* glsl */ `
uniform float uFront; uniform float uDrown;
/** 某处的山长出了多少，0 是还没开始，1 是长好 */
float risen(float d){
  float grown = smoothstep(0., 1., clamp((uFront - 3. - d)/(5. + d*.42), 0., 1.));
  // 落水前一刻，湖岸从里往外退开，把山河收走。镜头正在急坠，看上去就是湖面扑过来
  return uDrown > 0. ? grown*smoothstep(uDrown, uDrown*1.5, d) : grown;
}
`;

export const CONTOUR_GLSL = /* glsl */ `
${GROWTH_GLSL}
uniform float uMaterial; uniform float uLine; uniform float uRing; uniform float uAge;
uniform vec3 uLineColor;
/** 某处的线从圆弯成等高线弯了多少，比隆起早一点 */
float bent(float d){ return smoothstep(0., 1., clamp((uFront - d)/(4. + d*.3), 0., 1.)); }
/** 涟漪的相位：越往外圈距越宽，镜头拉高后屏幕上的疏密不变 */
float ringPhase(float d){ return 3.1*log(1. + d/.3) - uRing; }
/**
 * 返回这一点的线有多亮。m 是从圆弯成等高线的程度：山面上传 bent(d)；
 * 水面上永远传 0，因为湖心没有海拔可循，线就一直是圆的，等岸上的线接过去再淡掉。
 */
float contourLine(vec2 xz, float h, float m){
  float d = length(xz);
  float phase = mix(ringPhase(d), max(h, 0.)/.78 - 1.5, m);
  float width = fwidth(phase);
  float off = abs(fract(phase - .5) - .5);
  float line = 1. - smoothstep(width*.55, width*1.5, off);
  float soft = exp(-pow(off/max(width*7., 1e-5), 2.))*.13;   // 线两侧的微光，按屏幕像素算宽度
  line *= 1. - smoothstep(.3, .9, width);                    // 线挤得太密时淡掉，免得闪
  float arrived = max(smoothstep(0., .8, -ringPhase(d)), bent(d));  // 涟漪和前沿都还没到的地方没有线
  return (line + soft)*arrived*exp(-d*.012);
}
`;
