/** 小人的骨架：胯、上身、头、手、脚各在哪，算出每根骨头怎么转。actor.ts 用，平时不用看。 */
import type * as THREE from 'three';
import {BONE, knuckles, type Measure} from './actorbody';
import type {Face} from './actorface';
import {add, ease, mix, mix3, type V3} from './maths';
import {along, cross, dot, unit} from './sculpt';

/** 一只手：掌心在哪、手指和掌心朝哪、四指弯多少度。firm 是 0 时手只顺着小臂，1 时完全按写的方向；poke 是 1 时食指单独伸直 */
export type Palm = {to: V3; fingers: V3; palm: V3; firm: number; curl: number; poke?: number};
/** 某一刻的样子。at、turn 是在世界里站哪、朝哪；其余都在小人自己的坐标里，身高算 1，角度是 [往前弯, 往左转, 往右歪] */
export type Stance = {
  at: V3; turn: number;
  /** 胯比站直时挪了多少、转了多少；上身怎么弯 */
  hips: V3; sway: V3; bend: V3;
  head: V3; gaze: [number, number]; blink: number; face: Face;
  /** 左手、右手；左脚、右脚。脚给的是脚踝 */
  hands: [Palm, Palm];
  feet: [{at: V3; tip: number; out: number}, {at: V3; tip: number; out: number}];
  /** 吸气到哪，-1 到 1 */
  breath: number;
  /** 发梢比头落后几度：抬、转 */
  trail?: [number, number];
};

export const sub = (a: V3, b: V3) => along(a, b, -1);
/** 先侧歪、再前弯、最后左右转 */
export const spin = (p: V3, [pitch, yaw, roll]: V3): V3 => {
  const [a, b, c] = [pitch, yaw, roll].map(d => (d * Math.PI) / 180) as V3;
  const [x, y] = [p[0] * Math.cos(c) - p[1] * Math.sin(c), p[0] * Math.sin(c) + p[1] * Math.cos(c)];
  const [h, z] = [y * Math.cos(a) - p[2] * Math.sin(a), y * Math.sin(a) + p[2] * Math.cos(a)];
  return [x * Math.cos(b) + z * Math.sin(b), h, z * Math.cos(b) - x * Math.sin(b)];
};
/** 身上的一点跟着胯、跟着胸口走到了哪 */
export function torso(m: Measure, {hips, sway, bend}: Pick<Stance, 'hips' | 'sway' | 'bend'>) {
  const core: V3 = [0, 0.5 * m.B, 0];
  const onHips = (p: V3) => add(add(core, hips), spin(sub(p, core), sway));
  const waist = onHips(m.waist);
  return {core, waist, onHips, onChest: (p: V3) => add(waist, spin(sub(p, m.waist), bend))};
}
export const mirror = (p: V3, side: number): V3 => [side ? -p[0] : p[0], p[1], p[2]];

/** cloth 是到脚踝的裙子：坐下时大腿上的布要压平 */
export function createSkeleton(three: typeof THREE, m: Measure, cloth: boolean) {
  const V = three.Vector3;
  type Q = THREE.Quaternion;
  const [basis, axle] = [new three.Matrix4(), new V()];
  const v = (p: V3) => new V(...p);
  const euler = ([pitch, yaw, roll]: V3) => new three.Quaternion().setFromEuler(new three.Euler((pitch * Math.PI) / 180, (yaw * Math.PI) / 180, (roll * Math.PI) / 180, 'YXZ'));
  const turn = (p: V3, q: Q) => v(p).applyQuaternion(q).toArray() as V3;
  /** y 朝 a、x 尽量朝 b 的朝向 */
  const facing = (a: V3, b: V3) => {
    const x = unit(along(b, a, -dot(a, b)));
    return new three.Quaternion().setFromRotationMatrix(basis.makeBasis(v(x), v(a), v(cross(x, a))));
  };
  const turned = (from: [V3, V3], to: [V3, V3]) => facing(...to).multiply(facing(...from).invert());
  const between = (a: Q, b: Q, u: number) => a.clone().slerp(b, u);
  /** 两节胳膊或腿：中间那个关节在哪。pole 是关节往哪边拐 */
  const joint = (a: V3, b: V3, l1: number, l2: number, pole: V3) => {
    const d = sub(b, a);
    const far = Math.min(Math.hypot(...d), (l1 + l2) * 0.998);
    const dir = unit(d);
    const s = (l1 * l1 - l2 * l2 + far * far) / (2 * far);
    const out = unit(along(pole, dir, -dot(pole, dir)));
    return {mid: along(along(a, dir, s), out, Math.sqrt(Math.max(l1 * l1 - s * s, 0))), end: along(a, dir, far), hinge: cross(dir, out)};
  };
  const grips = knuckles(m);
  const [middle, thick] = [0.48 * m.hand, 0.11 * m.hand]; // 掌心离手腕多远、手掌一半有多厚
  const down: V3 = [0, -1, 0];

  /** 算出每根骨头，交给 bone；顺便告诉外面两只手真正到了哪 */
  return (stance: Stance, bone: (index: number, from: V3, to: V3, turn: Q, size?: V3) => void = () => {}) => {
    const {onHips, onChest, waist, core} = torso(m, stance);
    const [qHips, qChest] = [euler(stance.sway), euler(stance.bend)];
    const air = stance.breath;
    bone(BONE.hips, core, onHips(core), qHips);
    bone(BONE.waist, m.waist, waist, between(qHips, qChest, 0.5));
    const lung: V3 = [0, 0.78 * m.B, 0];
    bone(BONE.chest, lung, onChest(lung), qChest, [1 + 0.01 * air, 1, 1 + 0.018 * air]);
    bone(BONE.head, m.neck, add(onChest(m.neck), [0, 0.0015 * air, 0]), euler(stance.head));

    const hands = [0, 1].map(side => {
      const a = BONE.arm[side]!;
      const {to, fingers, palm, firm, curl, poke = 0} = stance.hands[side]!;
      const [arm, inward] = [mirror(m.arm, side), mirror(grips.z, side)];
      const [restShoulder, restElbow, restWrist] = [mirror(m.shoulder, side), mirror(m.elbow, side), mirror(m.wrist, side)];
      const base = onChest(restShoulder);
      const high = ease(-0.12, 0.3, (to[1] - base[1]) / m.B); // 手举过肩，肩膀跟着耸、胳膊肘往外开
      const shoulder = add(base, [0, (0.028 * high + 0.003 * air) * m.B, 0]);
      const pole = mirror(mix3([0.5, -0.55, -0.75], [1, -0.7, -0.1], high), side);
      const want = turned([arm, inward], [fingers, palm]);
      const hinge = cross(arm, [0, 0, -1]);
      let [qUpper, qFore, qHand] = [want, want, want];
      let reach = joint(shoulder, to, m.upper, m.fore, pole);
      for (let i = 0; i < 4; i += 1) { // 手腕在哪要看手朝哪，手朝哪又要看小臂，来回几次就对上了
        const [upper, fore] = [unit(sub(reach.mid, shoulder)), unit(sub(reach.end, reach.mid))];
        qUpper = turned([arm, hinge], [upper, reach.hinge]);
        qFore = turned([arm, hinge], [fore, reach.hinge]);
        qHand = between(qFore, want, firm);
        const wrist = along(along(to, turn(arm, qHand), -middle), turn(inward, qHand), -thick);
        reach = joint(shoulder, wrist, m.upper, m.fore, pole);
      }
      bone(a, restShoulder, shoulder, between(qChest, qUpper, 0.5));
      bone(a + 1, restShoulder, shoulder, qUpper);
      bone(a + 2, restElbow, reach.mid, between(qUpper, qFore, 0.5));
      bone(a + 3, restElbow, reach.mid, qFore);
      bone(a + 4, restWrist, reach.end, qHand);
      const onHand = (p: V3) => add(reach.end, turn(sub(p, restWrist), qHand));
      const close = (degrees: number) => qHand.clone().multiply(new three.Quaternion().setFromAxisAngle(axle.set(...cross(arm, inward)), (degrees * Math.PI) / 180));
      const [four, thumb] = [mirror(grips.four, side), mirror(grips.thumb, side)];
      bone(a + 5, four, onHand(four), close(m.poise ? curl : curl * (1 - poke)));
      if (m.poise) { const index = mirror(grips.index, side); bone(BONE.index[side]!, index, onHand(index), close(curl * (1 - poke))); }
      bone(a + 6, thumb, onHand(thumb), close(curl * (0.3 + 0.45 * poke)));
      const [y, z] = [turn(arm, qHand), turn(inward, qHand)];
      return {to: along(along(reach.end, y, middle), z, thick), fingers: y, palm: z};
    });

    for (const side of [0, 1]) {
      const l = BONE.leg[side]!;
      const {at, tip, out} = stance.feet[side]!;
      const [restHip, restKnee, restAnkle] = [mirror(m.hip, side), mirror(m.knee, side), mirror(m.ankle, side)];
      const hip = onHips(restHip);
      const knee = joint(hip, at, m.thigh, m.shin, spin([0, 0.05, 1], [0, out * 0.6, 0]));
      const [thigh, shin] = [unit(sub(knee.mid, hip)), unit(sub(knee.end, knee.mid))];
      const bow = cross(down, [0, 0, 1]);
      const [qThigh, qShin] = [turned([down, bow], [thigh, knee.hinge]), turned([down, bow], [shin, knee.hinge])];
      const sat = ease(0.75, 0.35, -thigh[1]);
      const [lap, hem]: [V3, number] = cloth ? [[1, 1, mix(1, 0.52, sat)], mix(0.55, 1, sat)] : [[1, 1, 1], 1]; // 裙摆只跟小腿一半，脚跟抬起来才不会把它整片掀开
      bone(l, restHip, hip, between(qHips, qThigh, 0.5));
      bone(l + 1, restHip, hip, qThigh, lap);
      bone(l + 2, restKnee, knee.mid, between(qThigh, qShin, 0.5));
      bone(l + 3, restKnee, knee.mid, between(qThigh, qShin, hem));
      bone(l + 4, restAnkle, knee.end, euler([tip, out, 0]));
    }
    return hands;
  };
}
