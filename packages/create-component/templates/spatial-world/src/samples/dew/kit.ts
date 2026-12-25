/** 这部片里实体的公共做法：圆角块、车削件，和一层“谁发光都照得到旁边”的反光。 */
import type * as THREE from 'three';
import type {V3} from '../../stage/maths';
import {createSolids} from '../../stage/solids';
import type {Stage} from '../../stage/types';

type Three = typeof THREE;

/** 圆角方块，法线是光滑的，贴近看也没有折痕 */
export function roundBox(three: Three, w: number, h: number, d: number, r: number, steps = 6) {
  const n = steps * 2 + 1;
  const geometry = new three.BoxGeometry(1, 1, 1, n, n, n).toNonIndexed();
  const position = geometry.attributes.position!;
  const normal = geometry.attributes.normal!;
  const p = new three.Vector3();
  const s = new three.Vector3();
  for (let i = 0; i < position.count; i += 1) {
    p.fromBufferAttribute(position, i);
    s.set(Math.sign(p.x), Math.sign(p.y), Math.sign(p.z));
    p.normalize();
    normal.setXYZ(i, p.x, p.y, p.z);
    position.setXYZ(i, (w / 2 - r) * s.x + p.x * r, (h / 2 - r) * s.y + p.y * r, (d / 2 - r) * s.z + p.z * r);
  }
  return geometry;
}

export const lathe = (three: Three, points: [number, number][], n = 72) => new three.LatheGeometry(points.map(([x, y]) => new three.Vector2(x, y)), n);

/** 所有实体共用：水汽自己发的一点光、门边的暖光，都会照到旁边的东西上 */
export const createGlow = (three: Three) => ({
  uMote: {value: new three.Vector3()}, uMoteOn: {value: 1}, uHeat: {value: 0}, uOpen: {value: 0}, uRim: {value: 0}, uSoft: {value: 0.02},
});
const GLOW = /* glsl */ `
uniform vec3 uMote; uniform float uMoteOn; uniform float uHeat; uniform float uOpen; uniform float uRim; uniform float uSoft;
const vec3 AMBER = vec3(1.7, .52, .1);
vec3 spill(vec3 p, vec3 n, vec3 albedo){
  vec3 to = uMote - p; float d2 = dot(to, to);
  vec3 c = albedo*vec3(1., .86, .66)*uMoteOn*.055*max(dot(n, to*inversesqrt(d2 + 1e-6))*.75 + .25, 0.)/(d2 + .035);
  vec3 q = vec3(clamp(p.x, -3.45, 3.45), clamp(p.y, .8, 16.8), .1);
  vec3 way = q - p; float e2 = dot(way, way);
  float side = step(3.55, abs(p.x)) + step(1.2, p.z);           // 门边漏出来的光只照到柜子外面
  return c + albedo*AMBER*uHeat*side*.5*max(dot(n, way*inversesqrt(e2 + 1e-6))*.8 + .2, 0.)/(e2 + .9);
}
float cellNoise(vec3 p, vec3 n){ return noiseOn(p, n).g; }
`;

export type Solid = ReturnType<typeof createSolids>;
export type Place = {at: V3; size?: V3; turn?: V3};
export type Kit = ReturnType<typeof createKit>;

/** solid 造一种东西，put 摆好它。cast 为 false 的不投影子 */
export function createKit(stage: Stage, glow: ReturnType<typeof createGlow>) {
  const solid = (input: Parameters<typeof createSolids>[1]) => createSolids(stage, {
    ...input, declare: GLOW + (input.declare ?? ''), uniforms: {...glow, ...input.uniforms},
    surface: `${input.surface ?? ''}\n glow += spill(vWorld, n, albedo);`,
  });
  const all: Solid[] = [];
  const casts: Solid[] = [];
  const put = (one: Solid, places: Place[], cast = true) => {
    places.forEach((p, i) => one.place(i, p.at, p.size, p.turn));
    one.commit();
    all.push(one);
    if (cast) casts.push(one);
    return one;
  };
  return {solid, put, all, casts};
}
