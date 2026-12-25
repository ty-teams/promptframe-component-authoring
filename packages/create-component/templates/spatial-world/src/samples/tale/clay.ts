/** 捏泥人：把一堆简单形状连颜色一起并成一件，一件只画一次。人物、灯、桌椅、屋子都用它。 */
import type * as THREE from 'three';
import type {V3} from '../../stage/maths';
import {createSolids} from '../../stage/solids';
import type {Stage} from '../../stage/types';

type Put = {at?: V3; turn?: V3; size?: V3 | number; rough?: number; metal?: boolean; lamp?: boolean};

export function createClay(three: typeof THREE) {
  const parts: THREE.BufferGeometry[] = [];
  const matrix = new three.Matrix4();
  let outer = new three.Matrix4();
  const add = (geometry: THREE.BufferGeometry, color: V3, {at = [0, 0, 0], turn = [0, 0, 0], size = 1, rough = 0.75, metal, lamp}: Put = {}) => {
    const flat = geometry.index ? geometry.toNonIndexed() : geometry;
    const s: V3 = typeof size === 'number' ? [size, size, size] : size;
    flat.applyMatrix4(matrix.compose(new three.Vector3(...at), new three.Quaternion().setFromEuler(new three.Euler(...turn)), new three.Vector3(...s)).premultiply(outer));
    const count = flat.getAttribute('position').count;
    const tint = new Float32Array(count * 4);
    for (let i = 0; i < count; i += 1) tint.set([...color, Math.min(0.98, rough) + (lamp ? 2 : metal ? 1 : 0)], i * 4);
    flat.setAttribute('aTint', new three.BufferAttribute(tint, 4));
    parts.push(flat);
  };
  const ball = (color: V3, r: V3 | number, put: Put = {}) => add(new three.SphereGeometry(1, 40, 28), color, {...put, size: r});
  /** 圆角方块 */
  const block = (color: V3, [w, h, d]: V3, put: Put = {}, r = Math.min(w, h, d) * 0.18) => {
    const g = new three.BoxGeometry(w, h, d, 8, 8, 8);
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    const v = new three.Vector3();
    const c = new three.Vector3();
    for (let i = 0; i < p.count; i += 1) {
      // 每边第一格压进圆角里
      const bend = (x: number, half: number) => {
        const u = x / half;
        const a = Math.abs(u);
        return Math.sign(u) * (a > 0.74 ? half - r + ((a - 0.75) / 0.25) * r : (a / 0.75) * (half - r));
      };
      v.set(bend(p.getX(i), w / 2), bend(p.getY(i), h / 2), bend(p.getZ(i), d / 2));
      c.set(Math.max(-w / 2 + r, Math.min(w / 2 - r, v.x)), Math.max(-h / 2 + r, Math.min(h / 2 - r, v.y)), Math.max(-d / 2 + r, Math.min(d / 2 - r, v.z)));
      v.sub(c);
      if (v.lengthSq() < 1e-10) v.set(n.getX(i), n.getY(i), n.getZ(i));
      v.normalize();
      n.setXYZ(i, v.x, v.y, v.z);
      v.multiplyScalar(r).add(c);
      p.setXYZ(i, v.x, v.y, v.z);
    }
    add(g, color, put);
  };
  /** 绕竖轴转出来的：点是 [半径, 高] */
  const turned = (color: V3, profile: [number, number][], put: Put = {}, around = 56) =>
    add(
      new three.LatheGeometry(
        new three.SplineCurve(profile.map(([x, y]) => new three.Vector2(x, y))).getPoints(profile.length * 7).map(p => new three.Vector2(Math.max(0, p.x), p.y)),
        around,
      ),
      color,
      put,
    );
  /** 沿一串点走的管子，每个点粗细不同 */
  const limb = (color: V3, points: V3[], radii: number[], put: Put = {}) => {
    const curve = new three.CatmullRomCurve3(points.map(p => new three.Vector3(...p)));
    const [along, around] = [28, 18];
    const g = new three.TubeGeometry(curve, along, 1, around);
    const p = g.getAttribute('position');
    const c = new three.Vector3();
    for (let i = 0; i <= along; i += 1) {
      const u = (i / along) * (radii.length - 1);
      const k = Math.min(radii.length - 2, Math.floor(u));
      const f = u - k;
      const r = radii[k]! + (radii[k + 1]! - radii[k]!) * f * f * (3 - 2 * f);
      curve.getPointAt(i / along, c);
      for (let j = 0; j <= around; j += 1) {
        const n = i * (around + 1) + j;
        p.setXYZ(n, c.x + (p.getX(n) - c.x) * r, c.y + (p.getY(n) - c.y) * r, c.z + (p.getZ(n) - c.z) * r);
      }
    }
    g.computeVertexNormals();
    add(g, color, put);
  };
  /** 把里面捏的东西整个挪动、缩放、转向 */
  const within = ({at = [0, 0, 0], turn = [0, 0, 0], size = 1}: {at?: V3; turn?: V3; size?: number}, make: () => void) => {
    const before = outer;
    outer = before
      .clone()
      .multiply(new three.Matrix4().compose(new three.Vector3(...at), new three.Quaternion().setFromEuler(new three.Euler(...turn)), new three.Vector3(size, size, size)));
    make();
    outer = before;
  };
  return {
    add,
    ball,
    block,
    turned,
    limb,
    within,
    build(stage: Stage, surface = '', extra: {declare?: string; uniforms?: Record<string, {value: unknown}>; count?: number; thin?: boolean} = {}) {
      const total = parts.reduce((sum, one) => sum + one.getAttribute('position').count, 0);
      const out = new three.BufferGeometry();
      for (const [name, size] of [['position', 3], ['normal', 3], ['aTint', 4]] as const) {
        const data = new Float32Array(total * size);
        let at = 0;
        for (const part of parts) {
          const from = part.getAttribute(name).array as Float32Array;
          data.set(from, at);
          at += from.length;
        }
        out.setAttribute(name, new three.BufferAttribute(data, size));
      }
      for (const part of parts) part.dispose();
      return createSolids(stage, {geometry: out, color: [1, 1, 1], surface, ...extra});
    },
  };
}
export type Clay = ReturnType<typeof createClay>;

/** 屋里的一盏灯。用在 surface 里：把灯照到的加进 glow；几个大件会挡光，墙上就有影子 */
export function createLamp({three}: Stage, input: {at: V3; color: V3; balls: [number, number, number, number][]}) {
  const uniforms = {
    uLampAt: {value: new three.Vector3(...input.at)},
    uLampColor: {value: new three.Vector3(...input.color)},
    uBalls: {value: input.balls.map(b => new three.Vector4(...b))},
  };
  return {
    uniforms,
    declare: /* glsl */ `
      uniform vec3 uLampAt; uniform vec3 uLampColor; uniform vec4 uBalls[${input.balls.length}];
      vec3 lamp(vec3 p, vec3 n){
        vec3 to = uLampAt - p; float far = length(to); vec3 d = to/far;
        float open = 1.;
        for (int i = 0; i < ${input.balls.length}; i++) {
          vec3 c = uBalls[i].xyz - p; float along = dot(c, d);
          if (along < .02 || along > far) continue;
          if (dot(c, c) < uBalls[i].w*uBalls[i].w*1.35) continue;           // 自己不挡自己
          float miss = length(c - d*along), soft = .05 + .10*along;
          open *= smoothstep(uBalls[i].w - soft, uBalls[i].w + soft*.7, miss);
        }
        return uLampColor*(max(dot(n, d), 0.)*.85 + .15*max(dot(n, d)*.5 + .5, 0.))*open/(.22 + far*far);
      }`,
  };
}
