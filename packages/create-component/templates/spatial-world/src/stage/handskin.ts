/**
 * 手的骨头和皮肤，hand.ts 用，平时不用看。整只手是一块连着的皮，不是几根圆柱插在手掌上。
 * 坐标：右手，手腕在原点，手指朝 +y，掌心朝 +z，大拇指在 +x 那边；手腕到中指尖长 1。
 */
import {ease, mix, type V3} from './maths';
import {along, cone, dot, merge, sculpt, unit} from './sculpt';

/** 一根手指：根在哪、三节各多长、四个关节处多粗 */
type Digit = {root: V3; long: V3; thick: [number, number, number, number]};
/** 拇指、食指、中指、无名指、小指。比真手短一点、胖一点 */
export const DIGITS: Digit[] = [
  {root: [0.105, 0.13, 0.045], long: [0.21, 0.155, 0.1], thick: [0.098, 0.078, 0.073, 0.06]},
  {root: [0.168, 0.5, 0], long: [0.185, 0.12, 0.085], thick: [0.07, 0.064, 0.06, 0.052]},
  {root: [0.054, 0.525, 0.004], long: [0.2, 0.135, 0.09], thick: [0.072, 0.066, 0.061, 0.053]},
  {root: [-0.062, 0.505, 0], long: [0.185, 0.125, 0.085], thick: [0.069, 0.063, 0.058, 0.051]},
  {root: [-0.168, 0.455, -0.006], long: [0.145, 0.09, 0.075], thick: [0.062, 0.055, 0.051, 0.045]},
];
/** 一根手指的姿势：aim 是伸直时朝哪，bend 是往哪边弯，curls 是三个关节各弯多少度 */
export type Bend = {aim: V3; bend: V3; curls: V3};
export const finger = (spread: number, ...curls: V3): Bend => ({aim: [Math.sin((spread * Math.PI) / 180), Math.cos((spread * Math.PI) / 180), 0], bend: [0, 0, 1], curls});
/** 捏皮肤时手指微微张开，彼此不粘连；大拇指取各手势的中间位置，虎口才不会拧出褶子 */
export const REST: Bend[] = [{aim: [0.55, 0.64, 0.54], bend: [-0.5, 0.3, 0.8], curls: [0, 8, 8]}, finger(13, 6, 9, 7), finger(3.5, 6, 9, 7), finger(-6, 6, 9, 7), finger(-17, 6, 9, 7)];

/** 三节骨头各从哪里起、朝哪、哪面朝里，最后一项是指尖 */
export function bonesOf(digit: Digit, pose: Bend) {
  const aim = unit(pose.aim);
  const bend = unit(along(pose.bend, aim, -dot(pose.bend, aim)));
  let [at, angle] = [digit.root, 0];
  const bones = digit.long.map((long, i) => {
    angle += (pose.curls[i]! * Math.PI) / 180;
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    const dir: V3 = [aim[0] * c + bend[0] * s, aim[1] * c + bend[1] * s, aim[2] * c + bend[2] * s];
    const inner: V3 = [bend[0] * c - aim[0] * s, bend[1] * c - aim[1] * s, bend[2] * c - aim[2] * s];
    const bone = {at, dir, inner};
    at = along(at, dir, long);
    return bone;
  });
  return {bones, tip: at};
}

let done: ReturnType<typeof build> | undefined;
/** 捏一次要小半秒，捏好了所有的手共用 */
export const sculptHand = () => done ??= build(0.0145);

function build(step: number) {
  const chains = DIGITS.map((digit, i) => ({digit, ...bonesOf(digit, REST[i]!)}));
  const cones = chains.map(({digit, bones, tip}) => bones.map((bone, i) => cone(bone.at, bones[i + 1]?.at ?? tip, digit.thick[i]!, digit.thick[i + 1]!)));
  const palms = [cone([0.075, 0.1, 0], [0.15, 0.47, 0], 0.088, 0.074), cone([0.03, 0.1, 0], [0.05, 0.49, 0.002], 0.09, 0.076), cone([-0.025, 0.1, 0], [-0.058, 0.47, 0], 0.09, 0.074), cone([-0.075, 0.12, 0.012], [-0.15, 0.42, 0], 0.092, 0.07)];
  const wrist = cone([0, -0.34, 0], [0, 0.06, 0], 0.112, 0.112);
  const chain = (f: number, x: number, y: number, z: number) => Math.min(cones[f]![0]!(x, y, z), cones[f]![1]!(x, y, z), cones[f]![2]!(x, y, z));
  const field = (x: number, y: number, z: number) => {
    let palm = 9;
    for (const one of palms) palm = merge(palm, one(x, y, z), 0.05);
    palm = merge(palm, wrist(x, y, z), 0.12);
    palm = merge(palm, cones[0]![0]!(x, y, z), 0.1); // 大拇指根下面那块肉
    let hand = palm;
    for (let f = 0; f < 5; f += 1) hand = merge(hand, merge(palm, chain(f, x, y, z), f ? 0.045 : 0.07), 0.012); // 手指之间不抹平，留出指缝
    return hand;
  };

  const {position, normal, faces} = sculpt(field, [-0.4, -0.3, -0.16], [0.48, 1.1, 0.44], step);
  const [skinIndex, skinWeight]: number[][] = [[], []];
  for (let i = 0; i < position.length; i += 3) {
    const p: V3 = [position[i]!, position[i + 1]!, position[i + 2]!];
    // 0 是小臂，1 是手掌，后面每根手指三节。离哪根手指近就跟哪根走，关节附近两节各分一点
    const weight = new Array<number>(17).fill(0);
    const far = chains.map((_, f) => chain(f, ...p));
    const near = Math.min(...far);
    const share = far.map(d => Math.exp((near - d) / 0.012));
    const total = share.reduce((a, b) => a + b);
    let rest = 1;
    chains.forEach(({digit, bones}, f) => {
      let mine = (share[f]! / total) * (1 - ease(0, f ? 0.045 : 0.1, far[f]!));
      bones.forEach((bone, i) => {
        const reach = digit.thick[i]! * (i ? 0.85 : 1);
        const past = ease(-reach, reach, dot([p[0] - bone.at[0], p[1] - bone.at[1], p[2] - bone.at[2]], bone.dir));
        if (i) weight[1 + f * 3 + i]! += mine * (1 - past);
        else rest -= mine * past;
        mine *= past;
      });
      weight[4 + f * 3]! += mine;
    });
    const arm = 1 - ease(-0.13, 0.05, p[1]);
    weight[0] = arm;
    weight[1]! += rest;
    for (let i = 1; i < 17; i += 1) weight[i]! *= 1 - arm;
    const top = weight.map((w, i) => [w, i] as const).sort((a, b) => b[0] - a[0]).slice(0, 4);
    const sum = top.reduce((all, [w]) => all + w, 0);
    for (const [w, i] of top) { skinIndex.push(i); skinWeight.push(w / sum); }
  }
  return {position, normal, skinIndex, skinWeight, faces};
}
export const mixBend = (a: Bend, b: Bend, u: number): Bend => {
  const lerp = (p: V3, q: V3) => p.map((v, i) => mix(v, q[i]!, u)) as V3;
  return {aim: lerp(a.aim, b.aim), bend: lerp(a.bend, b.bend), curls: lerp(a.curls, b.curls)};
};
