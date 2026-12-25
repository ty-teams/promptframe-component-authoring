/** 冰汽水：罐子先结霜，再冒出水珠，大颗的往下淌。 */
import type * as THREE from 'three';
import {mix, seededRandom, type V3} from '../../stage/maths';
import type {Stage} from '../../stage/types';
import {lathe, type Kit} from './kit';
import {CAN} from './path';

const CAN_PAINT = /* glsl */ `
vec3 canPaint(float a, float y){                     // 罐身印的花纹。水珠也要用它，透过去才看得到底下
  vec2 q = vec2((a + .42)*.36, y - .72); float d = length(q), ang = atan(q.y, q.x);
  vec3 c = mix(vec3(.8, .16, .015), vec3(.95, .36, .03), smoothstep(.2, 1.2, y));
  float ring = 1. - smoothstep(.283, .287, d), rind = smoothstep(.255, .259, d);
  vec3 slice = mix(vec3(1., .47, .04), vec3(1., .86, .6), max(rind, max(smoothstep(.95, .985, abs(cos(ang*5.)))*step(.03, d), 1. - smoothstep(.02, .026, d))));
  slice = mix(slice, vec3(.9, .22, .01), step(.272, d)); c = mix(c, slice, ring);
  return mix(c, vec3(1., .84, .6), step(abs(y - .27), .012) + step(abs(y - 1.11), .012));
}`;

export function createCan({three, seed}: Stage, {solid, put}: Kit) {
  const random = seededRandom(seed + 41);
  const r = 0.36;
  const can = put(solid({
    geometry: lathe(three, [[0, 0.05], [0.24, 0.02], [0.27, 0], [0.31, 0.06], [r, 0.17], [r, 1.2], [0.33, 1.3], [0.3, 1.33], [0.305, 1.36], [0.29, 1.35], [0.27, 1.31], [0, 1.31]], 128),
    color: [0.75, 0.17, 0.02], roughness: 0.32, metal: 0.25,
    surface: `float y = vLocal.y, a = atan(vLocal.x, vLocal.z);
      float side = step(.17, y)*step(y, 1.2);
      if (side > .5) albedo = canPaint(a, y); else { albedo = vec3(.6, .61, .63); metal = 1.; rough = .24; }
      float frost = noiseOn(vWorld*1.6, n).g*side; rough = mix(rough, .62, frost*uFrost); albedo = mix(albedo, albedo*.82 + vec3(.05, .06, .07), frost*uFrost*.7);
      glow += albedo*uFill*(.35 + .65*max(dot(n, normalize(vec3(-.55, .35, .75))), 0.));`,
    declare: CAN_PAINT + 'uniform float uFrost; uniform vec3 uFill;',
    uniforms: {uFrost: {value: 0}, uFill: {value: new three.Vector3(0.1, 0.12, 0.16)}},
  }), [{at: CAN}]);

  // 水珠：先冒出来，再慢慢长大，几颗大的往下淌
  const COUNT = 2100;
  const beads = Array.from({length: COUNT}, (_, i) => {
    const angle = -0.42 + (random() + random() - 1) * 2.6;
    const big = random() ** 5;
    return {
      angle, y: 0.2 + random() * 0.98, size: 0.0028 + 0.005 * random() + 0.0135 * big,
      born: random() * 0.75, slide: big > 0.55 && i % 3 === 0 ? 0.25 + random() * 0.5 : 0, flat: 0.55 + 0.2 * random(),
    };
  });
  const drops = put(solid({
    geometry: new three.SphereGeometry(1, 20, 14), count: COUNT, color: [0.02, 0.02, 0.02], roughness: 0.07,
    pick: i => [beads[i]!.y, random(), random(), random()],
    declare: CAN_PAINT + 'uniform vec3 uFill;', uniforms: {uFill: can.uniforms.uFill!},
    surface: `vec3 v = normalize(cameraPosition - vWorld); float face = max(dot(n, v), 0.);
      vec3 o = vWorld - vec3(${CAN.map(x => x.toFixed(2)).join(', ')}); vec3 out_ = normalize(vec3(o.x, 0., o.z));
      vec3 bend = (n - out_*dot(n, out_))*vSize.x*1.5;                            // 水珠是凸透镜：底下的花纹在里面是倒的、放大的
      vec3 at = o - bend; vec3 under = canPaint(atan(at.x, at.z), at.y);
      vec3 base = uFill*(.35 + .65*max(dot(out_, normalize(vec3(-.55, .35, .75))), 0.));
      vec3 through = normalize(-uSun*vec3(1., 1.6, 1.) + v*.25);
      float low = smoothstep(.45, 1., dot(n, through)), high = smoothstep(.25, .95, dot(n, vec3(0., 1., 0.)));
      glow += under*base*(1. + 3.4*low*low - .55*high) + uSunColor*under*.16*low*low;
      glow *= .42 + .58*smoothstep(.0, .3, face);
      vec3 m = reflect(-v, n); float pane = smoothstep(.95, .975, dot(m, normalize(vec3(-.6, .62, .5))));
      glow += vec3(.8, .95, 1.15)*pane*.6;`,
  }), [], false);

  const spin: V3 = [0, 0, 0];
  return {
    /** wet：0 到 1，水珠长到哪一步 */
    update(wet: number, fill: number) {
      can.uniforms.uFrost!.value = Math.min(1, wet * 2.4);
      (can.uniforms.uFill!.value as THREE.Vector3).set(0.15, 0.17, 0.21).multiplyScalar(fill);
      beads.forEach((bead, i) => {
        const age = Math.min(1, Math.max(0, (wet - bead.born) / 0.32));
        const size = bead.size * (1 - (1 - age) ** 3);
        const late = Math.max(0, wet - bead.slide - 0.3);
        const y = bead.slide ? Math.max(0.19, bead.y - late * late * 2.2) : bead.y;
        spin[1] = bead.angle;
        drops.place(i, [CAN[0] + Math.sin(bead.angle) * r, CAN[1] + y, CAN[2] + Math.cos(bead.angle) * r],
          [Math.max(size, 1e-5) * mix(1, 0.92, bead.slide), Math.max(size, 1e-5) * (bead.slide ? 1.25 : 1.04), Math.max(size * bead.flat, 1e-5)], spin);
      });
      drops.mesh.visible = wet > 0;
      drops.commit();
    },
  };
}
