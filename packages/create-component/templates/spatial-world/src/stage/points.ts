/**
 * 一群光点从一处走到另一处：字散成光点、尘埃聚成零件、离子排成晶格，都是它。
 *
 *   const dust = createPoints(stage, {count: 3000, color: [2, 1.3, .6], size: .02,
 *     place: (i, random) => ({from: words.samplePoint(random), to: latticePoint(i)})});
 *   dust.update({travel, alpha, height});     // travel 从 0 走到 1，alpha 多亮，height 是 update 收到的那个
 *
 * 位置由时间直接算出，跳到任意一帧结果都一样。把 `.points` 放进 build 返回的 front 里，会叠在云和透镜前面。
 */
import {seededRandom} from './maths';
import type {Stage, V3} from './types';

export function createPoints({three, air, seed}: Stage, input: {
  count: number;
  color: V3;
  /** 光点直径，世界单位 */
  size: number;
  place(i: number, random: () => number): {from: V3; to: V3};
  /** 路上飘多散，世界单位 */
  drift?: number;
  /** 0 是一起走，1 是一个接一个走 */
  stagger?: number;
}) {
  const random = seededRandom(seed + input.count);
  const from = new Float32Array(input.count * 3);
  const to = new Float32Array(input.count * 3);
  for (let i = 0; i < input.count; i += 1) {
    const one = input.place(i, random);
    from.set(one.from, i * 3);
    to.set(one.to, i * 3);
  }
  const geometry = new three.BufferGeometry();
  geometry.setAttribute('position', new three.BufferAttribute(from, 3));
  geometry.setAttribute('aTo', new three.BufferAttribute(to, 3));
  geometry.setAttribute('aPick', new three.BufferAttribute(Float32Array.from({length: input.count * 3}, random), 3));
  const uniforms = {
    ...air.uniforms, uColor: {value: new three.Vector3(...input.color)}, uSize: {value: input.size},
    uTravel: {value: 0}, uAlpha: {value: 0}, uHeight: {value: 1080}, uDrift: {value: input.drift ?? 0.3}, uStagger: {value: input.stagger ?? 0.5},
  };
  const material = new three.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, depthTest: false, blending: three.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec3 aTo; attribute vec3 aPick;
      uniform float uTime; uniform float uTravel; uniform float uAlpha; uniform float uHeight; uniform float uSize; uniform float uDrift; uniform float uStagger;
      varying float vAlpha;
      void main(){
        float u = clamp((uTravel*(1. + uStagger) - aPick.x*uStagger), 0., 1.);
        u = u*u*(3. - 2.*u);
        vec3 sway = vec3(sin(uTime*.9 + aPick.y*40.), sin(uTime*.7 + aPick.z*37.), cos(uTime*.8 + aPick.x*31.));
        vec3 p = mix(position, aTo, u) + sway*uDrift*(4.*u*(1. - u) + .06);
        vec4 mv = viewMatrix*modelMatrix*vec4(p, 1.);
        gl_Position = projectionMatrix*mv;
        float far = max(-mv.z, .05);
        float pixels = uHeight*uSize*(.5 + 1.2*aPick.z*aPick.z)*projectionMatrix[1][1]/far;
        gl_PointSize = clamp(pixels, 1.6, uHeight*.05);
        // 小于一个多像素的点改成变暗，否则会闪
        vAlpha = uAlpha*(.65 + .35*sin(uTime*(1.5 + 3.*aPick.y) + aPick.x*50.))*min(1., pixels/1.6);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; varying float vAlpha;
      void main(){
        float r = length(gl_PointCoord - .5)*2.;
        if (r > 1.) discard;
        gl_FragColor = vec4(uColor*(exp(-r*r*5.) + .7*exp(-r*r*40.))*vAlpha, 1.);
      }`,
  });
  const points = new three.Points(geometry, material);
  points.frustumCulled = false;
  return {
    points,
    /** travel：走到哪一步；alpha：多亮；height：画面高度，直接转交 update 收到的那个 */
    update({travel, alpha, height}: {travel: number; alpha: number; height: number}) {
      points.visible = alpha > 0.001;
      uniforms.uTravel.value = travel;
      uniforms.uAlpha.value = alpha;
      uniforms.uHeight.value = height;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
