/** 光标：全片的主角。朱砂红的一竖，打字、起飞、带路，最后落回纸上。 */
import {createSolids} from '../../stage/solids';
import type {Stage, V3} from '../../stage/types';
import {CINNABAR} from './page';

/** 在哪、多高（一个字高是 1）、前后仰多少度（-90 是躺在桌面上的纸里）、左右歪多少、亮不亮 */
export type Mark = {at: V3; size: number; tilt: number; lean: number; turn: number; on: number; /** 钉在画面上不动，世界在它身后走 */ pinned?: boolean};

const TAIL = 44;
export function createCursor(stage: Stage) {
  const {three} = stage;
  const bar = createSolids(stage, {
    geometry: new three.BoxGeometry(0.085, 1.02, 0.03),
    color: CINNABAR,
    uniforms: {uHot: {value: 0}},
    declare: 'uniform float uHot;',
    surface: 'albedo = vec3(0.); metal = 1.; rough = 1.; glow = mix(vec3(.80, .058, .022), uColor, uHot);',
  });
  const tail = createSolids(stage, {
    geometry: new three.BoxGeometry(0.04, 0.9, 0.04),
    color: CINNABAR,
    count: TAIL,
    pick: i => [i / TAIL, 0, 0, 0],
    surface: 'albedo = vec3(0.); metal = 1.; rough = 1.; glow = uColor*mix(.8, .12, vPick.x);',
  });
  // 钉在画面上的那一竖单独画：运动模糊只认镜头，会把跟着镜头走的东西也糊掉。
  // 做法是用普通材质另做一份，放进 build 返回的 front，它在模糊之后才画
  const still = new three.Mesh(
    new three.BoxGeometry(0.085, 1.02, 0.03),
    new three.MeshBasicMaterial({color: new three.Color().setRGB(0.8, 0.058, 0.022), depthTest: false, depthWrite: false, toneMapped: false}),
  );
  still.frustumCulled = false;
  const [spin, euler, quaternion] = [new three.Euler(), new three.Euler(), new three.Quaternion()];
  return {
    solids: [bar, tail],
    still,
    /** fly：飞着的时候更亮，还拖一条尾巴 */
    update(markAt: (t: number) => Mark, t: number, fly: number) {
      const now = markAt(t);
      still.visible = now.on > 0.5 && now.pinned === true;
      bar.mesh.visible = now.on > 0.5 && !still.visible;
      bar.uniforms.uHot!.value = fly;
      const turnOf = (one: Mark): V3 => {
        // 先转向，再仰头，再歪
        spin.setFromQuaternion(quaternion.setFromEuler(euler.set((one.tilt * Math.PI) / 180, (one.turn * Math.PI) / 180, (one.lean * Math.PI) / 180, 'YXZ')), 'XYZ');
        return [spin.x, spin.y, spin.z];
      };
      bar.place(0, now.at, [now.size, now.size, now.size], turnOf(now));
      bar.commit();
      still.position.set(...now.at);
      still.scale.setScalar(now.size);
      still.quaternion.setFromEuler(euler.set((now.tilt * Math.PI) / 180, (now.turn * Math.PI) / 180, (now.lean * Math.PI) / 180, 'YXZ'));
      tail.mesh.visible = fly > 0.02;
      if (tail.mesh.visible) {
        for (let i = 0; i < TAIL; i += 1) {
          const one = markAt(t - (i + 1) * 0.0075);
          const s = one.size * fly * (1 - i / TAIL);
          tail.place(i, one.at, [s * 0.9, s * (1 - i / TAIL) ** 2.4 * 0.62, s * 0.9], turnOf(one));
        }
        tail.commit();
      }
    },
    dispose() {
      bar.dispose();
      tail.dispose();
      still.geometry.dispose();
      still.material.dispose();
    },
  };
}
