/**
 * 一只手，带一截袖子，从画外伸进来。黏土偶的样子，不做真皮肤。换、开、递、晃这些动作，画面里要有手在做。
 *
 *   // createPath 里：和机位表一个写法，时刻、位置、朝向、手势。两行一样就是停住
 *   const reach = createReach(timeline, [
 *     {beat: 'in', at: 0, to: [3, 1, 0], fingers: [-1, 0, 0], palm: [0, 0, 1], shape: 'loose'},
 *     {beat: 'in', at: 0.6, to: [0, 0.5, -0.1], fingers: [-1, 0, 0], palm: [0, 0, 1], shape: 'grip', curl: -60},   // 先张开，往手背那边让一点再套上去
 *     {beat: 'in', at: 1, to: [0, 0.5, 0], fingers: [-1, 0, 0], palm: [0, 0, 1], shape: 'grip'}]);
 *   // build 里。elbow 是胳膊从哪伸来，写到画外；grip 是要握的东西的半径
 *   const hand = createHand(stage, {elbow: [6, 1, 1], grip: 0.25});
 *   const carry = createCarry(three, [0, 0, 0], [{by: reach, from: 2, to: 5}]);   // 东西原来放在哪，谁从第几秒拿到第几秒
 *   // update 里
 *   hand.update(reach(t));  carry(t, cup.matrix);                      // cup.matrixAutoUpdate 要先设成 false
 *
 * to 写手里那一点，不是手腕：握着的东西的中心、捏住的那一点、食指尖、摊开时的掌心。手自己摆过去。
 * fingers 是手指朝哪，palm 是掌心朝哪，弯起来的手指按没弯时算。握圆柱时，圆柱的轴和这两个方向都垂直。
 * 捏的时候两指往掌心那面伸，一前一后夹住：从上面捏起一张立着的卡片，掌心朝下，fingers 正对卡片的面。
 * 手势五种：open 摊开、loose 放松、pinch 捏、grip 握、point 指。左手加 side: 'left'；size 是手腕到中指尖多长，默认 1，成年人的手大约是马克杯的两倍高。
 * objects 里放 hand.group，影子和 cover 里放 ...hand.parts，dispose 里 hand.dispose()。
 *
 * 像人，不像机械臂：先张开再握；握紧停一下才提；放下时往下沉一点再托稳；先松开、停一停，再抽手。
 * 手指不能一根一根单独动，弹琴、打字这类别用它。
 */
import type * as THREE from 'three';
import {bonesOf, DIGITS, finger, mixBend, REST, sculptHand, type Bend} from './handskin';
import {clamp01, curve3, ease, hex, mix3, scale, type V3} from './maths';
import {along, cross, unit} from './sculpt';
import {createMatter, createSolids, type Matter} from './solids';
import {clay} from './surfaces';
import {keyTimes, type Timeline} from './timeline';
import type {Stage} from './types';

/** 手势：张开、放松、捏、握、指。curl 是在这个手势上每个关节再弯几度，负数是松开 */
type Pose = {shape: 'open' | 'loose' | 'pinch' | 'grip' | 'point'; curl?: number};
export type HandKey = Pose & {beat: string; at: number; to: V3; fingers: V3; palm: V3};
/** 某一刻手在哪、什么手势。从 from 到 into 走了 u */
export type Grasp = {to: V3; fingers: V3; palm: V3; from: Pose; into: Pose; u: number};

/** 手的动作表。wrist 是手腕多松：手往一边走，手指会拖在后面一点，0 是僵的 */
export function createReach(timeline: Timeline, keys: HandKey[], wrist = 0.7) {
  const times = keyTimes(timeline, keys, '手的动作表');
  const [to, fingers, palm] = (['to', 'fingers', 'palm'] as const).map(name => curve3(times, keys.map(key => key[name])));
  return (t: number): Grasp => {
    let i = 0;
    while (i < keys.length - 2 && t >= times[i + 1]!) i += 1;
    const into = Math.min(i + 1, keys.length - 1);
    const [here, before] = [to!(t), to!(t - 0.09)];
    const drag = here.map((v, k) => (before[k]! - v) * wrist) as V3;
    return {to: here, fingers: along(fingers!(t), drag, 1), palm: palm!(t), from: keys[i]!, into: keys[into]!, u: into > i ? clamp01((t - times[i]!) / (times[into]! - times[i]!)) : 1};
  };
}

/** 手里那一点的坐标系：y 是手指方向，z 是掌心方向 */
type Palm = Pick<Grasp, 'to' | 'fingers' | 'palm'>;
function frameOf(three: typeof THREE, {to, fingers, palm}: Palm, matrix: THREE.Matrix4) {
  const y = unit(fingers);
  const x = unit(cross(y, palm));
  return matrix.makeBasis(new three.Vector3(...x), new three.Vector3(...y), new three.Vector3(...cross(x, y))).setPosition(...to);
}

/** 东西被谁从几秒拿到几秒。握着就跟手走，松开就停在松开的地方。只由时间决定，从哪一帧开始画都一样 */
export function createCarry(three: typeof THREE, rest: V3, holds: {by: (t: number) => Palm; from: number; to: number}[]) {
  const [start, end] = [new three.Matrix4(), new three.Matrix4()];
  return (t: number, matrix: THREE.Matrix4) => {
    matrix.makeTranslation(...rest);
    for (const {by, from, to} of holds) if (t > from) matrix.premultiply(frameOf(three, by(from), start).invert()).premultiply(frameOf(three, by(Math.min(t, to)), end));
    return matrix;
  };
}

/** 手势表。finger 的第一个数是往大拇指那边偏几度，后面是三个关节各弯几度。hold 是“手里那一点”在哪 */
function shapesFor(grip: number, pinch: number): Record<Pose['shape'], {digits: Bend[]; hold: V3}> {
  const thumb = (aim: V3, bend: V3, ...curls: V3): Bend => ({aim, bend, curls});
  const hold: V3 = [0, 0.37, 0.085 + grip];
  /** 握：每一节手指弯到碰着圆柱为止 */
  const wrap = (pose: Bend, f: number): Bend => {
    for (let i = 0; i < 3; i += 1) {
      const gap = () => {
        const {bones, tip} = bonesOf(DIGITS[f]!, pose);
        const [a, b] = [bones[i]!.at, bones[i + 1]?.at ?? tip];
        const [dy, dz, py, pz] = [b[1] - a[1], b[2] - a[2], hold[1] - a[1], hold[2] - a[2]];
        const s = clamp01((dy * py + dz * pz) / (dy * dy + dz * dz));
        return Math.hypot(py - dy * s, pz - dz * s) - grip - DIGITS[f]!.thick[i + 1]! * (f ? 0.94 : 1.25); // 肉会压扁一点，大拇指根肉厚
      };
      while (pose.curls[i]! < 95 && gap() > 0) pose.curls[i]! += 1;
    }
    return pose;
  };
  /** 捏：大拇指不动，食指和中指松到中间正好隔着那么厚 */
  const press = thumb([0.14, 0.83, 0.53], [0, -0.53, 0.83], 0, 10, 12);
  const under = bonesOf(DIGITS[0]!, press).tip;
  const top = under[1] + DIGITS[0]!.thick[3]! * 0.92;
  const meet = (pose: Bend, f: number): Bend => {
    const low = () => {
      const {bones, tip} = bonesOf(DIGITS[f]!, pose);
      return Math.min(bones[2]!.at[1] - DIGITS[f]!.thick[2]!, tip[1] - DIGITS[f]!.thick[3]!);
    };
    for (; pose.curls[0]! > 0 && low() < top + pinch; pose.curls[0]! -= 1) pose.curls[1]! += 0.4; // 指尖一直朝着掌心那面
    return pose;
  };
  return {
    open: {digits: [thumb([0.82, 0.52, 0.2], [-0.4, 0.3, 0.8], 0, 4, 2), finger(11, 5, 7, 4), finger(3, 2, 5, 3), finger(-5, 4, 7, 4), finger(-15, 7, 9, 6)], hold: [0, 0.33, 0.1]},
    loose: {digits: [thumb([0.6, 0.66, 0.42], [-0.6, 0.3, 0.7], 0, 14, 14), finger(7, 20, 26, 14), finger(2, 27, 32, 18), finger(-4, 33, 38, 20), finger(-11, 38, 40, 22)], hold: [0, 0.36, 0.16]},
    pinch: {digits: [press, meet(finger(-1, 90, 28, 10), 1), meet(finger(5, 90, 28, 10), 2), finger(-3, 48, 40, 22), finger(-9, 38, 38, 22)], hold: [under[0], top + pinch / 2, under[2]]},
    grip: {digits: [thumb([0.42, 0.1, 0.9], [-0.1, 1, 0], -34, -12, -8), finger(5, 0, 0, 0), finger(1, 0, 0, 0), finger(-3, 0, 0, 0), finger(-8, 0, 0, 0)].map(wrap), hold},
    point: {digits: [thumb([0.3, 0.66, 0.68], [-0.75, 0.25, 0.2], 0, 34, 40), finger(3, 3, 5, 3), finger(1, 74, 92, 52), finger(-3, 80, 94, 54), finger(-7, 82, 92, 54)], hold: [0.21, 0.94, 0.03]},
  };
}

/** 泥捏的皮肤：深浅不匀，指尖透一点红 */
const flesh = (color: V3) => ({
  color, roughness: 0.78, through: scale(color, 0.3), deep: 0.06,
  surface: /* glsl */ `{
    vec4 hand = ownNoise(.9);
    albedo *= .86 + .28*hand.r;
    float tip = smoothstep(.36, .62, length(vLocal - vec3(-.02, .4, 0.)));
    albedo = mix(albedo, albedo*vec3(1.1, .76, .68), tip*.6);
    rough -= .12*smoothstep(.45, .75, hand.g);
    n = ownBump(ownBump(n, 1.2, .009), 6., .0011);
  }`,
});

export function createHand(stage: Stage, input: {
  side?: 'left' | 'right';
  /** 手腕到中指尖多长，世界里的单位 */
  size?: number;
  /** 胳膊肘在哪，写到画外去 */
  elbow: V3;
  /** 要握的东西的半径、要捏的东西的厚度，世界里的单位 */
  grip?: number;
  pinch?: number;
  skin?: V3;
  sleeve?: V3;
  /** 袖子换料子，比如 wood()、velvet() */
  cloth?: Partial<Omit<Matter, 'geometry'>>;
}) {
  const {three} = stage;
  const size = input.size ?? 1;
  const flip = input.side === 'left' ? -1 : 1;
  const shapes = shapesFor((input.grip ?? 0.2 * size) / size, (input.pinch ?? 0.02 * size) / size);

  const skin = sculptHand();
  const geometry = new three.BufferGeometry();
  geometry.setAttribute('position', new three.Float32BufferAttribute(skin.position, 3));
  geometry.setAttribute('normal', new three.Float32BufferAttribute(skin.normal, 3));
  geometry.setAttribute('skinIndex', new three.Uint16BufferAttribute(skin.skinIndex, 4));
  geometry.setAttribute('skinWeight', new three.Float32BufferAttribute(skin.skinWeight, 4));
  geometry.setIndex(skin.faces);
  const place = (matrix: THREE.Matrix4, {at, dir, inner}: {at: V3; dir: V3; inner: V3}) =>
    matrix.makeBasis(new three.Vector3(...cross(dir, inner)), new three.Vector3(...dir), new three.Vector3(...inner)).setPosition(...at);
  // 第 0 根是小臂，第 1 根是手掌，后面每根手指三节
  const rest = [new three.Matrix4(), new three.Matrix4(), ...DIGITS.flatMap((digit, f) => bonesOf(digit, REST[f]!).bones.map(bone => place(new three.Matrix4(), bone)))];
  const bones = rest.map(() => Object.assign(new three.Bone(), {matrixAutoUpdate: false}));
  const {material, depth, uniforms} = createMatter(stage, {...flesh(input.skin ?? hex('#d99a72')), geometry, model: {USE_MODEL: ''}, uniforms: {uInner: {value: new three.Matrix4()}}});
  const mesh: THREE.SkinnedMesh<THREE.BufferGeometry, THREE.Material> = new three.SkinnedMesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.userData.depth = depth;
  mesh.add(...bones);
  mesh.bind(new three.Skeleton(bones, rest.map(one => one.clone().invert())), new three.Matrix4());

  // 袖子：一圈罗纹袖口，后面是松松的布，越往后越粗
  const outline: [number, number][] = [[0.13, -0.5], [0.135, -0.14], [0.15, -0.075], [0.178, -0.065], [0.192, -0.1], [0.19, -0.2], [0.186, -0.3], [0.21, -0.36], [0.235, -0.5], [0.245, -0.9], [0.27, -1.8], [0.3, -3.2], [0.34, -7]];
  const tube = new three.LatheGeometry(new three.SplineCurve(outline.map(p => new three.Vector2(...p))).getPoints(150).reverse(), 220);
  const spot = tube.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < spot.count; i += 1) {
    const [x, y, z] = [spot.getX(i), spot.getY(i), spot.getZ(i)];
    const turn = Math.atan2(z, x);
    const cuff = ease(-0.34, -0.29, y);
    const fold = Math.sin(y * 21 + Math.sin(turn * 2 + 1) * 1.6) * 0.5 + Math.sin(y * 9 - turn + Math.sin(turn * 3) * 0.8);
    const k = 1 + ease(0.14, 0.18, Math.hypot(x, z)) * (cuff * 0.022 * Math.cos(turn * 44) + (1 - cuff) * 0.035 * fold * ease(-0.33, -0.6, y));
    spot.setXYZ(i, x * k, y, z * k);
  }
  tube.computeVertexNormals();
  const sleeve = createSolids(stage, {geometry: tube, ...clay({color: input.sleeve ?? hex('#2f4a63'), scale: 3}), roughness: 0.95, ...input.cloth});
  sleeve.mesh.matrixAutoUpdate = false;

  const group = new three.Group();
  group.matrixAutoUpdate = false;
  group.add(mesh, sleeve.mesh);
  const spare = new three.Matrix4();
  const [turn, down, elbow] = [new three.Quaternion(), new three.Vector3(0, -1, 0), new three.Vector3()];
  const bent = (digit: Bend, more = 0): Bend => ({...digit, curls: digit.curls.map(c => c + (more < 0 ? Math.max(more, -Math.max(c, 0) * 0.85) : more)) as V3});
  return {
    /** 放进 objects */
    group,
    /** 交给 createShadow 和 cover */
    parts: [{mesh, uniforms}, {mesh: sleeve.mesh, uniforms: sleeve.uniforms}],
    /** 每帧调用，传 createReach 给的那一刻。胳膊肘也要动，就传第二项 */
    update({from, into, u, ...grasp}: Grasp, at: V3 = input.elbow) {
      const [a, b] = [shapes[from.shape], shapes[into.shape]];
      frameOf(three, grasp, group.matrix)
        .multiply(spare.makeScale(flip * size, size, size)).multiply(spare.makeTranslation(...scale(mix3(a.hold, b.hold, ease(0, 1, u)), -1)));
      // 食指先动，小指最后，手才不像夹子
      DIGITS.forEach((digit, f) => {
        const late = [0.06, 0, 0.05, 0.11, 0.17][f]!;
        const now = mixBend(bent(a.digits[f]!, from.curl), bent(b.digits[f]!, into.curl), ease(late, late + 0.83, u));
        bonesOf(digit, now).bones.forEach((bone, i) => place(bones[2 + f * 3 + i]!.matrix, bone));
      });
      elbow.set(...at).applyMatrix4(spare.copy(group.matrix).invert()).normalize();
      bones[0]!.matrix.makeRotationFromQuaternion(turn.setFromUnitVectors(down, elbow));
      sleeve.mesh.matrix.copy(bones[0]!.matrix);
      group.matrixWorldNeedsUpdate = true;
    },
    /** 五个指尖此刻在哪，大拇指是第 0 个。掌心和朝向就是 createReach 给的 to、fingers、palm */
    tips: () => DIGITS.map((digit, f) => new three.Vector3(0, digit.long[2], 0).applyMatrix4(bones[4 + f * 3]!.matrix).applyMatrix4(group.matrix).toArray() as V3),
    dispose() { for (const one of [geometry, material, depth, mesh.skeleton, sleeve]) one.dispose(); },
  };
}
export type Hand = ReturnType<typeof createHand>;
