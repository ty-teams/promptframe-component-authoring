/**
 * 一队大雁排成人字，从头顶飞过去，越飞越远。秋天、远行、盼来了什么，天上有它们就够了；镜头停下来以后，空着的那片天也有了动静。
 *
 *   const geese = createGeese(stage, {count: 13, from: [21, 63, -23], to: [43, 66, -85], when: [12.6, 17]});     objects: [geese.mesh]
 *   geese.update(t);
 *
 * from、to 是领头那只在 when 这两个时刻的位置，一秒十五米上下最像真的。只能远看，离镜头四十米往外；凑近了要换 dive/gulls.ts 那样有羽毛的。
 * 一只跟着一只拍翅膀，差半拍，看着才是一队；人字的两边一长一短，每只都轻轻浮沉，才不像一张印好的图案。
 */
import {add, scale, type V3} from '../../stage/maths';
import {createSolids} from '../../stage/solids';
import type {Stage} from '../../stage/types';

export function createGeese(stage: Stage, {count = 13, from, to, when: [start, end], beat = 17}: {count?: number; from: V3; to: V3; when: [number, number]; /** 翅膀拍多快，弧度一秒 */ beat?: number}) {
  const {three} = stage, corners: number[] = [], lump = (size: V3, at: V3) => corners.push(...new three.OctahedronGeometry(1, 1).scale(...size).translate(...at).getAttribute('position').array);
  // 头朝 -z：身子、脖子、头是三团，翅膀左右各一片，往后收，翼展一米六
  lump([0.11, 0.1, 0.42], [0, 0, 0]);
  lump([0.036, 0.036, 0.26], [0, 0.03, -0.56]);
  lump([0.045, 0.045, 0.1], [0, 0.04, -0.82]);
  const edge = (side: number, u: number): [V3, V3] => { const x = side * (0.05 + 0.76 * u); return [[x, 0.03, -0.18 - 0.1 * Math.sin(Math.PI * u) + 0.23 * u * u], [x, 0.03, 0.15 - 0.04 * u]]; };
  for (const side of [-1, 1]) for (let i = 0; i < 8; i += 1) { const [a, b] = edge(side, i / 8), [c, d] = edge(side, (i + 1) / 8); corners.push(...a, ...b, ...c, ...b, ...d, ...c); }
  const geometry = new three.BufferGeometry();
  geometry.setAttribute('position', new three.Float32BufferAttribute(corners, 3));
  geometry.computeVertexNormals();
  const solid = createSolids(stage, {
    geometry, count, color: [0.17, 0.145, 0.12], roughness: 1, gloss: 0, thin: true,
    warp: /* glsl */ `uniform float uTime;
      void warp(inout vec3 p, inout vec3 n){ float far = max(abs(p.x) - .07, 0.), one = uTime*${beat.toFixed(2)} - float(gl_InstanceID)*1.3; p.y += far*(.12 + .5*sin(one)) + far*far*.5*sin(one - 1.1); }`,   // 外面一截慢半拍
    surface: 'albedo = mix(albedo, vec3(.42, .38, .32), smoothstep(.02, -.05, vLocal.y)*step(abs(vLocal.x), .1)); albedo *= mix(1., .25, max(smoothstep(.5, .72, abs(vLocal.x)), step(vLocal.z, -.4)));',   // 肚子浅，翅尖和头颈深
  });
  const way = add(to, scale(from, -1)), long = Math.hypot(way[0], way[2]), [x, z] = [way[0] / long, way[2] / long], turn = Math.atan2(-x, -z), more = Math.round(count * 0.6);
  return {
    ...solid,
    update(t: number) {
      const head = add(from, scale(way, (t - start) / (end - start)));
      for (let i = 0; i < count; i += 1) {
        const [back, side] = i > more ? [i - more, -1] : [i, 1], behind = 1.9 * back + 0.2 * Math.sin(t * 0.9 + i * 2.3), aside = side * 1.4 * back + 0.15 * Math.sin(t * 0.7 + i * 1.9);
        solid.place(i, add(head, [-x * behind - z * aside, 0.25 * Math.sin(t * 1.1 + i * 1.7), -z * behind + x * aside]), [1, 1, 1], [0, turn, 0]);
      }
      solid.commit();
    },
  };
}
