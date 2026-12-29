/** 赶夜路的人：披着斗篷、戴着斗笠，一手提灯。只有离得近那一两秒看得清，再远就只剩灯了 */
import {hex} from '../../stage/maths';
import type {OneLight} from '../../stage/lights';
import {createSolids} from '../../stage/solids';
import type {Stage} from '../../stage/types';

export function createWalkers(stage: Stage, lights: OneLight[]) {
  const {three} = stage, shape = [[0.3, 0], [0.31, 0.08], [0.27, 0.6], [0.235, 1.05], [0.21, 1.3], [0.13, 1.41], [0.065, 1.45], [0.06, 1.5], [0.1, 1.56], [0.105, 1.62], [0.27, 1.6], [0.15, 1.7], [0.001, 1.78]] as const;
  const people = createSolids(stage, {
    geometry: new three.LatheGeometry(shape.map(([x, y]) => new three.Vector2(x, y)), 14), count: lights.length, color: hex('#5a4a3c'), roughness: 0.95,
    // 自己手里那盏灯照在自己身上
    surface: 'albedo *= .5 + .7*vPick.x; vec3 d = vec3(.36, 1.15, -.2) - vLocal; float r = dot(d, d); glow = albedo*vec3(1., .5, .18)*(max(dot(n, d)/sqrt(r), 0.)*.85 + .06)/(r + .04)*.55;',
  });
  return {
    mesh: people.mesh,
    update(t: number) {
      lights.forEach(({at: [x, y, z], going = [0, 0, 0]}, i) => { const step = t * 1.75 + i * 0.37; people.place(i, [x - 0.36 + going[0] * t, y - 1.15 + 0.025 * Math.abs(Math.sin(step * Math.PI)), z + 0.2 + going[2] * t], [1, 0.9 + 0.16 * ((i * 0.618) % 1), 1], [-0.05, 0, 0.035 * Math.sin(step * Math.PI)]); });
      people.commit();
    },
    dispose() { people.dispose(); },
  };
}
