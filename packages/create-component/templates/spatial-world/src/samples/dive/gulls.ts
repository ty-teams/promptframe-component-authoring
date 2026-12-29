/**
 * 一群海鸥，在崖壁前头盘旋，飞机从中间冲过去。真鸟的样子靠翅膀：分两截，里面一截先抬，外面一截慢半拍跟上，扇几下就停住滑翔一阵。
 *
 *   const gulls = createGulls(stage, 26);       objects: [...gulls.meshes]
 *   createGulls(stage, 9, {around: [0, 0, -40], high: [6, 20], wide: [10, 30]})      在哪一带、多高、圈多大，不写是峡湾里那一群
 *   gulls.update(t);
 *
 * 换成鹰、信天翁，把 inner、outer 的长和弦长改掉，扇得慢一点。
 */
import type * as THREE from 'three';
import {clamp01, curve, ease, hex, mix, seededRandom, type V3} from '../../stage/maths';
import {createSolids} from '../../stage/solids';
import type {Stage} from '../../stage/types';
import {createKit, hullOf} from './plane';

type Range = [from: number, to: number];
export function createGulls(stage: Stage, count: number, {around = [22, 0, -168], high: [low, top] = [88, 218], wide: [near, far] = [16, 46]}: {around?: V3; high?: Range; wide?: Range} = {}) {
  const {three} = stage, random = seededRandom(stage.seed + 5);
  const FLOCK = Array.from({length: count}, () => ({from: random() * 6.283, reach: near + (far - near) * random(), high: low + (top - low) * random(), speed: 0.26 + 0.16 * random(), beat: random() * 9, big: 0.95 + 0.3 * random()}));

  // ---- 身子：头在 -z，嘴是黄的，尾巴像一把小扇子
  const kit = createKit(three), white = hex('#d9d7d0');
  kit.put(hullOf(three, [[-0.33, 0.012, 0.012, 0.035], [-0.31, 0.034, 0.036, 0.036], [-0.26, 0.05, 0.054, 0.04], [-0.2, 0.048, 0.052, 0.025], [-0.08, 0.082, 0.085, 0], [0.08, 0.08, 0.08, 0], [0.24, 0.045, 0.045, 0.01], [0.34, 0.012, 0.012, 0.015]], 1, 40), white, 0.85);
  kit.put(new three.ConeGeometry(0.016, 0.075, 10).rotateX(-Math.PI / 2), hex('#d59a1e'), 0.45, [0, 0.03, -0.355]);
  for (const s of [-1, 1]) kit.put(new three.SphereGeometry(0.008, 10, 8), hex('#15130f'), 0.2, [s * 0.043, 0.052, -0.283]);
  const fan = new three.CircleGeometry(0.24, 12, -Math.PI / 2 - 0.42, 0.84).rotateX(Math.PI / 2);
  kit.put(fan.scale(1, 1, -1).rotateY(Math.PI), white, 0.85, [0, 0.012, 0.2]);

  /** 一截翅膀：从 x = 0 往外。rows 是 [离根部多远, 前缘 z, 后缘 z, 拱多高] */
  const wing = (side: number, rows: [number, number, number, number][], tip: number) => {
    const order = rows.map((_, i) => i), of = [0, 1, 2, 3].map(k => curve(order, rows.map(row => row[k]!)));
    const [NU, NV] = [30, 8], position: number[] = [], index: number[] = [], feather: number[] = [];
    for (let i = 0; i <= NU; i += 1) for (let j = 0; j <= NV; j += 1) {
      const [x, lead, trail, arch] = of.map(one => one((i / NU) * (rows.length - 1))) as [number, number, number, number], v = j / NV;
      position.push(side * x, arch * Math.sin(Math.PI * Math.min(1, v * 1.25) ** 0.7) + 0.0, mix(lead, trail, v));
      feather.push(x + tip, v);
      if (i && j) { const k = i * (NV + 1) + j; index.push(...(side > 0 ? [k, k - 1, k - NV - 1, k - 1, k - NV - 2, k - NV - 1] : [k, k - NV - 1, k - 1, k - 1, k - NV - 1, k - NV - 2])); }
    }
    const geometry = new three.BufferGeometry();
    geometry.setAttribute('position', new three.Float32BufferAttribute(position, 3));
    geometry.setAttribute('aFeather', new three.Float32BufferAttribute(feather, 2));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    return createSolids(stage, {
      geometry, count, thin: true, color: hex('#a3a8ae'), roughness: 0.85, through: [0.4, 0.38, 0.34],
      // 上面灰、下面白，翅尖黑，后缘一根根羽毛
      surface: /* glsl */ `{ float x = vFeather.x, v = vFeather.y; if (!gl_FrontFacing) albedo = vec3(.68, .67, .64); albedo = mix(albedo, vec3(.72, .71, .68), smoothstep(.78, .92, v));
        float quill = abs(fract(x*17.) - .5)*2.; if (v > .9 + .1*(1. - quill*quill)) discard; albedo *= 1. - .22*smoothstep(.75, 1., quill)*smoothstep(.3, .7, v)*fadeDetail(x*17.);
        albedo = mix(albedo, vec3(.03), smoothstep(.98, 1.06, x + .12*(v - .5))); }`,
    });
  };
  const body = createSolids(stage, {geometry: kit.done(), count, color: white, surface: 'albedo *= .86 + .2*ownNoise(3.).g;'});
  const pairs = [-1, 1].map(side => ({
    side,
    inner: wing(side, [[0, -0.12, 0.13, 0.03], [0.2, -0.15, 0.12, 0.034], [0.42, -0.2, 0.06, 0.028], [0.56, -0.215, 0.03, 0.02]], 0),
    outer: wing(side, [[0, -0.215, 0.03, 0.02], [0.2, -0.18, 0.045, 0.016], [0.45, -0.06, 0.09, 0.01], [0.62, 0.05, 0.13, 0.005], [0.7, 0.13, 0.15, 0]], 0.56),
  }));
  const solids = [body, ...pairs.flatMap(one => [one.inner, one.outer])];

  const [bird, first, second, turn] = [new three.Matrix4(), new three.Matrix4(), new three.Matrix4(), new three.Matrix4()], [spin, euler, spot, size] = [new three.Quaternion(), new three.Euler(0, 0, 0, 'YXZ'), new three.Vector3(), new three.Vector3()];
  const set = (one: {mesh: THREE.InstancedMesh}, i: number, matrix: THREE.Matrix4) => one.mesh.setMatrixAt(i, matrix);
  return {
    meshes: solids.map(one => one.mesh), solids,
    update(t: number) {
      FLOCK.forEach(({from, reach, high, speed, beat, big}, i) => {
        const way = i % 5 ? 1 : -1, a = from + t * speed * way, phase = t * 11 + beat;
        const flap = clamp01(0.12 + 1.3 * ease(-0.2, 0.7, Math.sin(t * 0.8 + beat)));                                      // 扇几下，滑一阵
        const up = 0.22 + 0.5 * flap * Math.sin(phase), out = -0.3 + 0.55 * flap * Math.sin(phase - 1.1);                   // 外面一截慢半拍
        spot.set(around[0] + Math.cos(a) * reach, high + 3 * Math.sin(t * 0.6 + beat) - 0.05 * flap * Math.sin(phase), around[2] + Math.sin(a) * reach * 0.8);
        bird.compose(spot, spin.setFromEuler(euler.set(0.04, -a + (way > 0 ? Math.PI : 0), 0.42 * way)), size.set(big, big, big));
        set(body, i, bird);
        for (const {side, inner, outer} of pairs) {
          first.copy(bird).multiply(turn.makeTranslation(side * 0.05, 0.035, -0.02)).multiply(turn.makeRotationZ(side * up));
          set(inner, i, first);
          second.copy(first).multiply(turn.makeTranslation(side * 0.56, 0, 0)).multiply(turn.makeRotationZ(side * out));
          set(outer, i, second);
        }
      });
      for (const one of solids) one.commit();
    },
    dispose() { for (const one of solids) one.dispose(); },
  };
}
