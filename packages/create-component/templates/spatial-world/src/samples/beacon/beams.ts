/**
 * 两条光：从同一盏灯里出来，一条对准，一条偏一度。一个单位一米；灯塔在原点，信号灯在两公里外的 +z 那头。
 *
 *   spot(0, s)、spot(1, s)      对准的、偏的那条，走出 s 米时在哪
 *   apart(s)                   这时候两条差多少米
 *   createBeams(stage)         两条线、两个亮头，加上它们照在东西上的光：别的东西 uniforms 里并进 beams.lit，
 *                              declare 里写 BEAMS_GLSL，surface 里加一句 glow += albedo*beams(vWorld, n)
 */
import type * as THREE from 'three';
import {createFlow} from '../../stage/flow';
import {clamp01, ease, type V3} from '../../stage/maths';
import type {Stage} from '../../stage/types';
import {LAMP} from '../transitions/wash/lighthouse';

/** 信号灯的灯口在哪，偏几度 */
export const LENS: V3 = [0, 1.9, 2000], OFF = 1;
const unit = (a: V3): V3 => a.map(v => v / Math.hypot(...a)) as V3;
const straight = unit([LAMP[0] - LENS[0], LAMP[1] - LENS[1], LAMP[2] - LENS[2]]), [c, s1] = [Math.cos((OFF * Math.PI) / 180), Math.sin((OFF * Math.PI) / 180)];
/** 两条各朝哪：偏的那条绕竖轴转一度 */
export const WAYS: [V3, V3] = [straight, [straight[0] * c - straight[2] * s1, straight[1], straight[2] * c + straight[0] * s1]];
export const spot = (line: 0 | 1, s: number): V3 => LENS.map((v, i) => v + WAYS[line][i]! * s) as V3;
/** 两条正中间 */
export const middle = (s: number): V3 => { const [a, b] = [spot(0, s), spot(1, s)]; return [(a[0] + b[0]) / 2, a[1], (a[2] + b[2]) / 2]; };
export const apart = (s: number) => 2 * s * Math.sin((OFF * Math.PI) / 360);
/** 到灯塔一共多远 */
export const ALL = Math.hypot(LAMP[0] - LENS[0], LAMP[1] - LENS[1], LAMP[2] - LENS[2]);
/** 两条的颜色：对准的冷白，偏的暖金 */
export const COOL: V3 = [0.42, 0.74, 1], WARM: V3 = [1, 0.46, 0.09];

/** 光线走过的地方，旁边的东西被它照亮多少。离线越远越暗，亮头前面还没走到的地方照不着 */
export const BEAMS_GLSL = /* glsl */ `
  uniform vec3 uLens; uniform vec3 uWayA; uniform vec3 uWayB; uniform vec2 uGone; uniform float uShine;
  vec3 beamBy(vec3 p, vec3 n, vec3 way, float gone, vec3 color, float wrap){
    vec3 q = p - uLens; float s = dot(q, way); vec3 to = way*clamp(s, 0., gone) - q; float d = length(to) + .05;
    float on = smoothstep(gone + 1.5, gone - .5, s)*.85 + .15*exp(-max(s - gone, 0.)*.6);
    return .75*color*on*min(1., gone*.25)*max((dot(n, to/d) + wrap)/(1. + wrap), 0.)/(d*(.35 + .22*d));
  }
  vec3 beams(vec3 p, vec3 n){ return uShine*(beamBy(p, n, uWayA, uGone.x, vec3(${COOL.join(', ')}), .06) + beamBy(p, n, uWayB, uGone.y, vec3(${WARM.map(v => v.toFixed(3)).join(', ')}), .06)); }
  // 湿的、亮的面上照出来的那条线：视线弹出去以后，离光线最近有多近
  vec3 beamsIn(vec3 p, vec3 r, float soft){
    vec3 sum = vec3(0.);
    for (int i = 0; i < 2; i++) {
      vec3 way = i == 0 ? uWayA : uWayB, q = p - uLens; float gone = i == 0 ? uGone.x : uGone.y, b = dot(r, way), s = dot(q, way), k = dot(q, r), e = max(1. - b*b, 1e-3);
      float along = max((b*s - k)/e, .05), on = clamp(s + b*along, 0., gone); vec3 near = uLens + way*on; along = max(dot(near - p, r), .05);
      float miss = length(p + r*along - near), wide = .03 + soft*along;
      sum += (i == 0 ? vec3(${COOL.join(', ')}) : vec3(${WARM.map(v => v.toFixed(3)).join(', ')}))*exp(-miss*miss/(wide*wide))*.045/wide;
    }
    return sum*uShine;
  }`;

export function createBeams(stage: Stage) {
  const {three, air} = stage, far = 3000;
  const lit = {uLens: {value: new three.Vector3(...LENS)}, uWayA: {value: new three.Vector3(...WAYS[0])}, uWayB: {value: new three.Vector3(...WAYS[1])}, uGone: {value: new three.Vector2(-9, -9)}, uShine: {value: 1}};
  // 点排得近处密、远处疏，贴着看也不变形
  const points = (line: 0 | 1, to: number) => [0, 0.5, 1.5, 4, 10, 25, 60, 120, 170, 190, 196, 200, 204, 210, 230, 280, 400, 700, 1100, 1500, 1800, 1950, 2000, 2060, 2200, 2500, to].filter((s, i, all) => s <= to && all.indexOf(s) === i).map(s => spot(line, s));
  const lines = [createFlow(stage, {kind: 'light', paths: [points(0, ALL)], color: [0.62, 1.3, 2.3], width: 0.02, halo: 1.4}), createFlow(stage, {kind: 'light', paths: [points(1, far)], color: [2.3, 0.86, 0.1], width: 0.022, halo: 1.4})] as const;
  // 亮头：一个始终朝着镜头的小片，中间一粒，四周一圈光，横着一道细芒。第三个留给灯塔点亮那一下
  const heads = [0, 1, 2].map(i => {
    const uniforms = {...air.uniforms, uAt: {value: new three.Vector3()}, uSize: {value: 0.5}, uBright: {value: 1}, uTint: {value: new three.Vector3(...(i === 1 ? WARM : i ? [1, 0.84, 0.6] as V3 : COOL))}};
    const material = new three.ShaderMaterial({
      uniforms, transparent: true, depthWrite: false, blending: three.AdditiveBlending,
      vertexShader: `uniform vec3 uAt; uniform float uSize; varying vec2 vAt; void main(){ vAt = position.xy*2.; vec4 p = viewMatrix*vec4(uAt, 1.); p.z += .12; p.xy += position.xy*uSize*max(1., -p.z*.05); gl_Position = projectionMatrix*p; }`,
      fragmentShader: `uniform float uBright; uniform vec3 uTint; varying vec2 vAt;
        void main(){ float r = length(vAt), rim = smoothstep(1., .2, r); float core = exp(-r*r*420.), ring = .05/(.02 + r*r*22.)*rim, ray = (exp(-abs(vAt.y)*90.)*exp(-abs(vAt.x)*4.5) + .55*exp(-abs(vAt.x)*90.)*exp(-abs(vAt.y)*9.))*rim;
          gl_FragColor = vec4((mix(uTint, vec3(1.), .45)*core*6. + uTint*(ring*.5 + ray*1.1))*uBright, 1.); }`,
    });
    const mesh = new three.Mesh(new three.PlaneGeometry(1, 1), material);
    mesh.frustumCulled = false; mesh.renderOrder = 7;
    return {mesh, uniforms, material};
  });
  return {
    lit, objects: [...lines.map(one => one.mesh), ...heads.map(one => one.mesh)] as THREE.Object3D[],
    /** gone 是走出去多少米，小于 0 是还没放出来；对准的那条走到灯塔就停 */
    /** struck 是碰上灯塔以后几秒，小于 0 是还没碰上 */
    update(gone: number, height: number, struck = -1, bright = 1) {
      const on = clamp01(gone / 0.06), ends = [Math.min(gone, ALL), gone] as const;
      lit.uGone.value.set(...ends);
      lit.uShine.value = on * bright;
      lines.forEach((line, i) => line.update({reach: Math.max(0, ends[i]!) / (i ? far : ALL), alpha: on * bright, height}));
      const burst = heads[2]!;
      burst.mesh.visible = struck >= 0; burst.uniforms.uAt.value.set(...LAMP); burst.uniforms.uSize.value = 1.3 + 8 * Math.exp(-struck * 2.2); burst.uniforms.uBright.value = Math.min(1, struck * 20) * (0.35 + 1.4 * Math.exp(-struck * 2.4));
      heads.slice(0, 2).forEach(({mesh, uniforms}, i) => {
        mesh.visible = on > 0 && !(i === 0 && gone > ALL);
        uniforms.uAt.value.set(...spot(i as 0 | 1, Math.max(0, ends[i]!)));
        uniforms.uBright.value = on * bright * (1 - ease(ALL + 200, ALL + 1100, gone));   // 偏的那条飞远了，就没进黑里
        uniforms.uSize.value = 0.25 + 0.9 * clamp01(gone / 6);
      });
    },
    dispose() { for (const line of lines) line.dispose(); for (const {mesh, material} of heads) { mesh.geometry.dispose(); material.dispose(); } },
  };
}

/** 一把标尺：在 s 米的地方，从两条光各引一根细线上来，中间横着量出差多少。lift 是引多高，thin 是线多粗；写哪个数由外面放，at 是字摆在哪 */
export function createMark(stage: Stage, s: number, lift: number, thin: number) {
  const [a, b] = [spot(0, s), spot(1, s)], up = (p: V3, h: number): V3 => [p[0], p[1] + h, p[2]], bar = lift * 0.86;
  const rises = createFlow(stage, {kind: 'light', straight: true, paths: [[up(a, lift * 0.06), up(a, lift)], [up(b, lift * 0.06), up(b, lift)]], color: [0.85, 0.85, 0.82], width: thin, halo: 0.05});
  const across = createFlow(stage, {kind: 'light', straight: true, paths: [[up(middleOf(a, b), bar), up(a, bar)], [up(middleOf(a, b), bar), up(b, bar)]], color: [0.85, 0.85, 0.82], width: thin, halo: 0.05});
  return {
    objects: [rises.mesh, across.mesh] as THREE.Object3D[], at: up(middleOf(a, b), bar),
    update(drawn: number, height: number) { rises.update({reach: clamp01(drawn * 2), alpha: clamp01(drawn * 4), height}); across.update({reach: clamp01(drawn * 2 - 1), alpha: clamp01(drawn * 4 - 2), height}); },
    dispose() { rises.dispose(); across.dispose(); },
  };
}
const middleOf = (a: V3, b: V3): V3 => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
