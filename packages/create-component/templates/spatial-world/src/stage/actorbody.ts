/**
 * 小人的身体，actor.ts 用，平时不用看。上衣、裤子、鞋、头、头发、手各是一块连着的泥，共用一副骨头。
 * 坐标：脚底在 y = 0，脸朝 +z，小人自己的左手在 +x；头顶（不算头发）高 1。捏的时候站直，胳膊斜着张开。
 */
import type * as THREE from 'three';
import {ease, type V3} from './maths';
import {along, carve, cone, cross, dot, egg, merge, ring, sculpt, skinned, unit, type Lump, type Skin} from './sculpt';
import type {Build, Frame, Outfit} from './figurebody';
import type {Hat} from './figurehat';

/** bald 是秃顶留一圈，none 是光头 */
/** 一大缕一大缕捏出来的，发梢会跟着头晃：短发、往后梳、齐耳、扎马尾。写实和三头身才有，样子在 figurestrands.ts */
export type Strands = 'crop' | 'combed' | 'lob' | 'tied';
export type Hair = 'short' | 'bob' | 'bun' | 'curly' | 'bald' | 'none' | /** 往后梳、两鬓退上去；刘海。这两种写实和三头身才有 */ 'swept' | 'fringe' | Strands;
/** 衣服的样子：毛衣加裤子、毛衣加长裙、交领长袍。裙子和长袍都到脚踝 */
export type Wear = 'pants' | 'skirt' | 'robe';
export type Shape = {heads: number; stout: number; hair: Hair; wear: Wear; build?: Build; frame?: Frame; outfit?: Outfit; hat?: Hat; glasses?: boolean; /** 头发多长，1 是平常 */ long?: number};

export const shapeOf = ({build, heads = build === 'real' ? 7.5 : build === 'toy' ? 3 : 3.4, stout = 1, hair = 'short', wear = 'pants', frame, outfit, hat, glasses, long}: Partial<Shape>): Shape => ({heads, stout, hair: build ? hair : ({swept: 'short', fringe: 'short', crop: 'short', combed: 'short', lob: 'bob', tied: 'bun'} as Partial<Record<Hair, Hair>>)[hair] ?? hair, wear, build, frame, outfit, hat, glasses, long});

/** 骨头编号。每个大关节中间多放一根转一半的，弯起来才不会瘪 */
export const BONE = {hips: 0, waist: 1, chest: 2, head: 3, arm: [4, 11], leg: [18, 23], total: 28, /** 写实和三头身的食指单独一根 */ index: [32, 33]} as const;
/** 从 arm 起：肩、上臂、肘、小臂、手、四指、拇指。从 leg 起：胯、大腿、膝、小腿、脚 */

export type Poise = {
  /** 站着歇在一条腿上：重心挪多少、胯歪几度、另一只脚往外往前多少、两条小臂伸多直、手往前多少 */
  shift: number; tip: number; step: V3; bent: [number, number]; ahead: [number, number];
  /** 走：一步迈多远、用几秒；脚掌往前往后多长；驼背几度 */
  gait: [number, number]; sole: [number, number]; stoop: number;
};
/** 各个关节在哪、各段多长 */
export function measure({heads, stout}: Pick<Shape, 'heads' | 'stout'>) {
  const R = 0.5 / heads;
  const B = 1 - 2 * R;
  const G = B * stout;
  const arm: V3 = unit([0.77, -0.64, 0.02]); // 垂下和举高的正中间，两头都不会把腋下扯开
  const shoulder: V3 = [0.135 * B * Math.sqrt(stout), 0.87 * B, 0];
  const [upper, fore, thigh, shin] = [0.205 * B, 0.19 * B, 0.2 * B, 0.185 * B];
  const elbow = along(shoulder, arm, upper);
  return {
    R, B, G, arm, shoulder, elbow, wrist: along(elbow, arm, fore), upper, fore, thigh, shin,
    waist: [0, 0.6 * B, 0] as V3, neck: [0, 0.975 * B, -0.01] as V3, skull: [0, B + R * 0.9, 0.05 * R] as V3,
    hip: [0.092 * G, 0.455 * B, 0] as V3, knee: [0.092 * G, 0.255 * B, 0] as V3, ankle: [0.092 * G, 0.07 * B, 0] as V3,
    /** 手腕到指尖 */
    hand: 0.165 * B,
    /** 胳膊垂下来时往哪边 */
    hang: [0.2, -1, 0.1] as V3,
    /** 垂下来时小臂伸多直 */
    slack: 0.95,
    /** 站着时腿伸多直 */
    straight: 0.99,
    /** 站着时胯往下坐多少 */
    sink: 0.004,
    /** 站着时脚离正中多远 */
    apart: 0.092 * G + 0.006,
    /** 站和走的讲究，写实和三头身才有。黏土小人站得正 */
    poise: undefined as Poise | undefined,
  };
}
export type Measure = ReturnType<typeof measure>;

/** 关节两边怎么分：上一根、转一半的、下一根。x 从 -1 到 1 走过这个关节 */
const share = (x: number): V3 => [1 - ease(-1, 0.1, x), ease(-1, 0.1, x) - ease(-0.1, 1, x), ease(-0.1, 1, x)];
const past = (p: V3, joint: V3, dir: V3, reach: number) => dot([p[0] - joint[0], p[1] - joint[1], p[2] - joint[2]], dir) / reach;
/** 只捏左边那只，右边照镜子 */
const both = (skin: Skin): Skin => {
  const n = skin.position.length / 3;
  const flip = (list: number[]) => list.map((v, i) => (i % 3 ? v : -v));
  const back = skin.faces.map((_, i) => n + skin.faces[i % 3 === 1 ? i + 1 : i % 3 === 2 ? i - 1 : i]!);
  return {position: [...skin.position, ...flip(skin.position)], normal: [...skin.normal, ...flip(skin.normal)], faces: [...skin.faces, ...back]};
};

export function sculptBody(three: typeof THREE, shape: Shape) {
  const m = measure(shape);
  const {R, B, G} = m;
  const robe = shape.wear === 'robe';
  const left = (p: V3): V3 => [Math.abs(p[0]), p[1], p[2]];
  const step = 0.0193 * B;
  /** 身子从下往上：胯、腰、胸 */
  const spine = (y: number) => share((y - m.waist[1]) / (0.11 * B));

  // ------------------------------------------------ 上衣：身子、两只袖子、领口
  const flat = 0.86; // 身子前后比左右薄
  const trunk = cone([0, 0.47 * B, 0], [0, 0.8 * B, 0], 0.184 * G, 0.126 * G);
  const yoke = cone([-0.085 * B, 0.856 * B, 0], [0.085 * B, 0.856 * B, 0], 0.074 * G);
  const [collar, throat] = [ring([0, 0.956 * B, 0.004 * B], 0.082 * B, 0.078 * B, 0.027 * B), cone([0, 0.86 * B, 0], [0, 0.945 * B, 0.002 * B], 0.1 * B, 0.082 * B)];
  const {shoulder: S, elbow: E, wrist: W, arm} = m;
  const upperSleeve = cone(S, E, 0.073 * G, 0.064 * G);
  const lowerSleeve = cone(E, along(W, arm, -0.045 * B), 0.064 * G, (robe ? 0.088 : 0.066) * G);
  const cuff = cone(along(W, arm, -0.03 * B), along(W, arm, 0.004 * B), 0.053 * G, 0.05 * G);
  const mouth = cone(along(W, arm, -0.03 * B), along(W, arm, 0.12 * B), 0.046 * G, 0.092 * G); // 长袍的袖口敞着
  const sleeve: Lump = (x, y, z) => {
    const u = ((x - S[0]) * arm[0] + (y - S[1]) * arm[1] + z * arm[2]) / (m.upper + m.fore);
    const turn = Math.atan2(z, (x - S[0]) * -arm[1] + (y - S[1]) * arm[0]);
    const fold = Math.sin(u * 34 + Math.sin(turn + 0.6) * 1.7) * ease(0.25, 0.5, u) * (1 - ease(0.7, 0.86, u)); // 肘弯那里堆几道褶
    const d = merge(upperSleeve(x, y, z), lowerSleeve(x, y, z), 0.03 * B);
    return (robe ? carve(d, mouth(x, y, z), 0.012 * B) : merge(d, cuff(x, y, z), 0.012 * B)) + fold * 0.0045 * B;
  };
  /** 长袍的镶边：两条领子在胸前交叉，左襟压右襟，加一条腰带。小于 1 的地方就是 */
  const [over, under] = [cone([0.084 * B, 0.955 * B, 0], [-0.1 * G, 0.6 * B, 0], 0), cone([-0.084 * B, 0.955 * B, 0], [-0.002 * G, 0.78 * B, 0], 0)];
  const trim = (x: number, y: number, z: number) => {
    const belt = Math.abs(y - 0.588 * B) / (0.03 * B);
    const back = Math.abs(y - 0.945 * B) / (0.02 * B);
    return Math.min(belt, z > -0.03 * B ? Math.min(over(x, y, 0), under(x, y, 0)) / (0.021 * B) : back);
  };
  const torso: Lump = (x, y, z) => {
    let d = trunk(x, y, z / flat) * flat;
    d = merge(merge(d, yoke(x, y, z), 0.09 * B), carve(throat(x, y, z), 0.95 * B - y, 0.01 * B), 0.03 * B);
    if (robe) return carve(d - 0.009 * B * ease(1.7, 0.6, trim(x, y, z)), y - 0.545 * B, 0.012 * B);
    const wave = Math.sin(y / B * 46 + Math.sin(Math.atan2(x, z) * 2 + 0.8) * 1.5) * ease(0.64, 0.54, y / B) * ease(0.47, 0.53, y / B);
    d += wave * 0.0035 * B - 0.007 * B * ease(0.485, 0.475, y / B); // 下摆收一道罗纹边
    return carve(d, y - 0.438 * B, 0.02 * B);
  };
  const top: Lump = (x, y, z) => {
    const d = merge(torso(x, y, z), sleeve(Math.abs(x), y, z), 0.045 * B);
    return robe ? d : merge(d, collar(x, y - z * 0.22, z), 0.014 * B);
  };
  const reachX = W[0] + 0.07 * G;
  const topSkin = sculpt(top, [-reachX, 0.4 * B, -0.2 * G], [reachX, 1.03 * B, 0.2 * G], step);
  const topShape = skinned(three, topSkin, BONE.total, (p, w) => {
    const q = left(p);
    const side = p[0] >= 0 ? 0 : 1;
    const a = BONE.arm[side]!;
    const mine = ease(0.012 * B, -0.022 * B, sleeve(...q) - torso(...p)) * ease(-1, 0.4, past(q, S, arm, 0.07 * B));
    const [low, half, high] = spine(p[1]);
    w[BONE.hips] = low * (1 - mine);
    w[BONE.waist] = half * (1 - mine);
    w[BONE.chest] = high * (1 - mine);
    const [one, two, three] = share(past(q, S, arm, 0.085 * B));
    const [, elbow, below] = share(past(q, E, arm, 0.07 * B));
    w[BONE.chest]! += one * mine;
    w[a] = two * mine;
    w[a + 1] = Math.max(0, three - elbow - below) * mine;
    w[a + 2] = elbow * mine;
    w[a + 3] = below * mine;
  }, p => {
    const q = left(p);
    const d = sleeve(...q);
    if (robe) { // 第一个数小于 1 是镶边，第二个数是领口里露出的中衣
      if (d < torso(...p)) return [(m.upper + m.fore - 0.01 * B - dot([q[0] - S[0], q[1] - S[1], q[2]], arm)) / (0.03 * B), 0];
      const cut = (p[1] / B - 0.955) / 0.355;
      return [trim(...p), p[2] > 0 && p[1] > 0.77 * B && p[0] < 0.084 * B + cut * (0.084 * B + 0.1 * G) && p[0] > -0.084 * B - cut * 0.17 * B ? 1 : 0];
    }
    if (d < torso(...p)) {
      const u: V3 = [q[0] - S[0], q[1] - S[1], q[2]];
      return [Math.abs(Math.atan2(u[2], u[0] * -arm[1] + u[1] * arm[0])), ease(-0.045 * B, -0.032 * B, dot(u, arm) - m.upper - m.fore)];
    }
    return [Math.abs(Math.atan2(p[0], p[2])), Math.max(ease(0.488, 0.478, p[1] / B), ease(0.935, 0.945, (p[1] - p[2] * 0.22) / B)) * 2];
  });

  // ------------------------------------------------ 裤子
  const {hip: H, knee: K, ankle: A} = m;
  const seat = egg([0, 0.475 * B, -0.004 * B], [0.15 * G, 0.085 * B, 0.13 * G]);
  const [legHigh, legLow] = [cone(H, K, 0.079 * G, 0.078 * G), cone(K, [A[0], 0.1 * B, 0], 0.077 * G, 0.074 * G)];
  const leg: Lump = (x, y, z) => {
    const fold = Math.sin((y / B) * 60 + Math.sin(Math.atan2(z, x - H[0]) + 1) * 1.6) * (ease(0.33, 0.27, y / B) * ease(0.17, 0.23, y / B) + ease(0.17, 0.13, y / B));
    return carve(merge(legHigh(x, y, z), legLow(x, y, z), 0.02 * B) + fold * 0.0035 * B - 0.008 * B * ease(0.098, 0.09, y / B), y - 0.05 * B, 0.014 * B);
  };
  const pants: Lump = (x, y, z) => {
    const one = leg(Math.abs(x), y, z);
    return merge(one, seat(x, y, z), 0.05 * B * ease(0.36, 0.46, y / B) + 1e-4);
  };
  const legWeights = (p: V3, w: number[]) => {
    const q = left(p);
    const l = BONE.leg[p[0] >= 0 ? 0 : 1]!;
    const down: V3 = [0, -1, 0];
    const [one, two, three] = share(past(q, H, down, 0.075 * B));
    const mine = ease(-0.012 * B, 0.012 * B, q[0]);
    const [, knee, below] = share(past(q, K, down, 0.08 * B));
    w[BONE.hips] = one + (1 - mine) * two;
    w[l] = two * mine;
    w[l + 1] = Math.max(0, three - knee - below);
    w[l + 2] = knee;
    w[l + 3] = below;
  };
  // 长裙：腰上收进衣服里，往下越来越宽，褶子也越来越深；里面掏空，只露出鞋。左半边跟左腿、右半边跟右腿，中间是匀的，所以腿怎么走都在裙子里
  const [high, low, hollow] = [cone([0, 0.6 * B, 0], [0, 0.46 * B, 0], 0.142 * G, 0.16 * G), cone([0, 0.46 * B, 0], [0, 0, 0], 0.16 * G, 0.252 * G), cone([0, 0.2 * B, 0], [0, -0.1 * B, 0], 0.135 * G, 0.212 * G)];
  const skirt: Lump = (x, y, z) => {
    const turn = Math.atan2(x, z);
    const pleat = Math.sin(turn * 13 + Math.sin(turn * 2 + 1) * 1.3 + (y / B) * 3);
    const d = merge(high(x, y, z / 0.9), low(x, y, z / 0.9), 0.04 * B) * 0.92 - (pleat * 0.017 - 0.006) * G * ease(0.52, 0.12, y / B);
    return carve(carve(d, Math.max(0.59 * B - y, -1), 0.01 * B), Math.min(hollow(x, y, z / 0.9), 1), 0.012 * B);
  };
  const skirtWeights = (p: V3, w: number[]) => {
    const [down, bend] = [ease(0.09 * B, -0.09 * B, p[1] - H[1]), ease(0.1 * B, -0.1 * B, p[1] - K[1])];
    const [low, half, high] = spine(p[1]);
    [w[BONE.hips], w[BONE.waist], w[BONE.chest]] = [low * (1 - down), half, high];
    for (const side of [0, 1]) {
      const [l, mine] = [BONE.leg[side]!, down * ease(-0.13 * B, 0.13 * B, side ? -p[0] : p[0])];
      [w[l + 1], w[l + 3]] = [mine * (1 - bend), mine * bend];
    }
  };
  const pantsShape = shape.wear === 'pants'
    ? skinned(three, sculpt(pants, [-0.25 * G, 0.02 * B, -0.2 * G], [0.25 * G, 0.6 * B, 0.2 * G], step), BONE.total, legWeights)
    : skinned(three, sculpt((x, y, z) => carve(skirt(x, y, z), y - 0.07 * B, 0.012 * B), [-0.32 * G, 0.03 * B, -0.3 * G], [0.32 * G, 0.63 * B, 0.3 * G], step), BONE.total, skirtWeights);

  // ------------------------------------------------ 鞋：圆头，底平
  const [heel, toe, tongue] = [cone([A[0], 0.05 * B, -0.03 * B], [A[0] * 1.03, 0.045 * B, 0.03 * B], 0.056 * B), egg([A[0] * 1.07, 0.04 * B, 0.082 * B], [0.066 * B, 0.054 * B, 0.075 * B]), cone([A[0], 0.05 * B, 0], [A[0], 0.12 * B, -0.004 * B], 0.05 * B)];
  const shoe: Lump = (x, y, z) => {
    let d = merge(merge(heel(x, y, z), toe(x, y, z), 0.05 * B), tongue(x, y, z), 0.03 * B);
    d -= 0.006 * B * ease(0.03, 0.024, y / B); // 鞋底多出一圈
    return carve(d, y, 0.008 * B);
  };
  const shoes = both(sculpt(shoe, [A[0] - 0.1 * B, -0.02 * B, -0.11 * B], [A[0] + 0.11 * B, 0.19 * B, 0.18 * B], step * 0.85));
  const shoesShape = skinned(three, shoes, BONE.total, (p, w) => { w[BONE.leg[p[0] >= 0 ? 0 : 1]! + 4] = 1; });

  // ------------------------------------------------ 手：四指并着一起弯，拇指单独动。先在自己的坐标里捏：手腕在原点，手指朝 +y，掌心朝 +z
  const hands = both(place(sculpt(mitten, [-0.42, -0.3, -0.3], [0.56, 1.12, 0.45], 0.04), m));
  const handsShape = skinned(three, hands, BONE.total, (p, w) => {
    const a = BONE.arm[p[0] >= 0 ? 0 : 1]!;
    const [x, y, z] = inHand(left(p), m);
    const curl = ease(0.36, 0.62, y) * (1 - ease(0.03, -0.03, fingers(x, y, z) - thumb(x, y, z)));
    const poke = ease(0.03, -0.05, thumb(x, y, z) - Math.min(fingers(x, y, z), palm(x, y, z))) * ease(0.12, 0.3, x);
    const arm = ease(0.05, -0.12, y);
    w[a + 3] = arm;
    w[a + 5] = curl * (1 - arm);
    w[a + 6] = poke * (1 - curl) * (1 - arm);
    w[a + 4] = Math.max(0, 1 - w[a + 3]! - w[a + 5]! - w[a + 6]!);
  });

  // ------------------------------------------------ 头：脸蛋鼓一点，鼻子、耳朵、脖子
  const c = m.skull;
  const at = (x: number, y: number, z: number): V3 => [c[0] + x * R, c[1] + y * R, c[2] + z * R];
  const size = (x: number, y: number, z: number): V3 => [x * R, y * R, z * R];
  const skull = egg(at(0, 0.06, -0.03), size(0.93, 0.94, 0.9));
  const jaw = egg(at(0, -0.36, 0.14), size(0.79, 0.6, 0.71));
  const nose = egg(at(0, -0.17, 0.92), size(0.115, 0.1, 0.13));
  const [ear, dent] = [egg(at(0.93, -0.13, -0.05), size(0.11, 0.2, 0.15)), egg(at(1.05, -0.12, 0.02), size(0.07, 0.11, 0.07))];
  const neck = cone([0, 0.88 * B, -0.004], at(0, -0.5, -0.05), 0.066 * B);
  const face: Lump = (x, y, z) => {
    let d = merge(skull(x, y, z), jaw(x, y, z), 0.34 * R);
    d = merge(d, nose(x, y, z), 0.09 * R);
    d = merge(d, carve(ear(Math.abs(x), y, z), dent(Math.abs(x), y, z), 0.05 * R), 0.05 * R);
    return merge(d, neck(x, y, z), 0.06 * R);
  };
  const headStep = 0.075 * R;
  const onHead = (_: V3, w: number[]) => { w[BONE.head] = 1; };
  const headShape = skinned(three, sculpt(face, [-1.2 * R, 0.86 * B, -1.1 * R], [1.2 * R, 1 + 0.12 * R, 1.25 * R], headStep), BONE.total, (p, w) => {
    const up = ease(0.93 * B, B, p[1]);
    w[BONE.head] = up;
    w[BONE.chest] = 1 - up;
  });
  const hairField = hairOf(shape.hair, (x, y, z) => merge(skull(c[0] + x * R, c[1] + y * R, c[2] + z * R), jaw(c[0] + x * R, c[1] + y * R, c[2] + z * R), 0.34 * R) / R);
  const hair = () => sculpt((x, y, z) => hairField((x - c[0]) / R, (y - c[1]) / R, (z - c[2]) / R) * R, [-1.5 * R, c[1] - 1.45 * R, -1.6 * R], [1.5 * R, c[1] + 1.95 * R, 1.35 * R], headStep * 1.1);
  const hairShape = shape.hair === 'none' ? undefined : skinned(three, hair(), BONE.total, onHead);
  return {measure: m, shapes: {top: topShape, pants: pantsShape, shoes: shoesShape, hands: handsShape, head: headShape, hair: hairShape}};
}

// ---------------------------------------------------- 手（长 1）
const palm: Lump = (() => {
  const [a, b, w] = [cone([0.13, 0.17, 0], [0.17, 0.46, 0.01], 0.15, 0.14), cone([-0.12, 0.17, 0], [-0.17, 0.44, 0.01], 0.15, 0.13), cone([0, -0.3, 0], [0, 0.12, 0], 0.17, 0.17)];
  return (x, y, z) => merge(merge(a(x, y, z), b(x, y, z), 0.12), w(x, y, z), 0.16);
})();
const fingers: Lump = (() => {
  const list = [[0.245, 0.95, 0.092], [0.083, 1.03, 0.095], [-0.08, 0.99, 0.092], [-0.235, 0.86, 0.084]].map(([x, y, r]) => {
    const knuckle: V3 = [x! * 0.88, 0.48, 0.01];
    const middle: V3 = [x!, 0.5 + (y! - 0.5) * 0.5, 0.03];
    return [cone(knuckle, middle, r! * 1.06, r!), cone(middle, [x! * 1.02, y! - r!, 0.09], r!, r! * 0.86)] as const;
  });
  return (x, y, z) => list.reduce((all, [a, b]) => merge(all, merge(a(x, y, z), b(x, y, z), 0.03), 0.012), 9);
})();
const thumb: Lump = (() => {
  const [a, b] = [cone([0.13, 0.16, 0.05], [0.33, 0.36, 0.11], 0.13, 0.105), cone([0.33, 0.36, 0.11], [0.39, 0.56, 0.15], 0.105, 0.09)];
  return (x, y, z) => merge(a(x, y, z), b(x, y, z), 0.04);
})();
const mitten: Lump = (x, y, z) => merge(merge(palm(x, y, z), fingers(x, y, z), 0.07), thumb(x, y, z), 0.05);
/** 手在身上的坐标系：x 大拇指那边，y 手指，z 掌心。左手的大拇指在前面，所以 x 朝 +z */
const handAxes = (m: Measure) => {
  const y = m.arm;
  const z = unit(cross([0, 0, 1], y).map(v => -v) as V3); // 掌心朝着大腿
  return {x: unit([0, 0, 1].map((v, i) => v - y[i]! * y[2]) as V3), y, z: dot(z, [-1, 0, 0]) > 0 ? z : (z.map(v => -v) as V3)};
};
const inHand = (p: V3, m: Measure): V3 => {
  const {x, y, z} = handAxes(m);
  const d: V3 = [p[0] - m.wrist[0], p[1] - m.wrist[1], p[2] - m.wrist[2]];
  return [dot(d, x) / m.hand, dot(d, y) / m.hand, dot(d, z) / m.hand];
};
const place = (skin: Skin, m: Measure): Skin => {
  const {x, y, z} = handAxes(m);
  const turn = (list: number[], size: number, from: V3) => {
    const out: number[] = [];
    for (let i = 0; i < list.length; i += 3) for (let k = 0; k < 3; k += 1) out.push(from[k]! + (x[k]! * list[i]! + y[k]! * list[i + 1]! + z[k]! * list[i + 2]!) * size);
    return out;
  };
  const flipped = dot(cross(x, y), z) < 0; // 捏的是右手，放到左边要照镜子，面的朝向也跟着翻
  return {
    position: turn(skin.position, m.hand, m.wrist), normal: turn(skin.normal, 1, [0, 0, 0]),
    faces: flipped ? skin.faces.map((_, i) => skin.faces[i % 3 === 1 ? i + 1 : i % 3 === 2 ? i - 1 : i]!) : skin.faces,
  };
};
/** 四指、拇指绕哪里弯，给 actor.ts 用 */
export const knuckles = (m: Measure) => {
  const {x, y, z} = handAxes(m);
  const spot = (a: number, b: number, d: number): V3 => [0, 1, 2].map(k => m.wrist[k]! + (x[k]! * a + y[k]! * b + z[k]! * d) * m.hand) as V3;
  return {x, y, z, four: spot(0, 0.48, 0.02), index: spot(0.12, 0.5, 0.03), thumb: spot(0.13, 0.16, 0.05)};
};

// ---------------------------------------------------- 头发。坐标：头的中心在原点，半个头高是 1
function hairOf(kind: Hair, head: Lump): Lump {
  /** 从头顶的发旋往外梳的一道道沟 */
  const comb = (x: number, y: number, z: number, deep: number, many: number) => {
    const [px, pz] = [x + 0.18, z + 0.28];
    return deep * Math.sin(Math.atan2(px, pz) * many + Math.sin(y * 5) * 0.7) * ease(0.1, 0.5, Math.hypot(px, pz));
  };
  const shell = (thick: number): Lump => (x, y, z) => head(x, y, z) - thick;
  /** 从哪里往下露出脸：额头的发际线，两鬓退到耳朵前面 */
  const open = (brow: number, side: number): Lump => {
    const hole = egg([0, brow - 1.02, 0.86], [side, 1.02, 0.86]);
    return (x, y, z) => hole(x, y, z);
  };
  /** 耳朵从头发里露出来 */
  const ears = egg([1.0, -0.2, 0.0], [0.34, 0.33, 0.27]);
  /** 贴着头走的一绺：给出正面看的 x、y，前后自己贴上去 */
  const lock = (points: [number, number][], radii: number[], k = 0.05, lift = 0.02): Lump => {
    const on = points.map(([x, y]): V3 => {
      let z = 1.2;
      while (z > -0.4 && head(x, y, z) > lift) z -= 0.01;
      return [x, y, z];
    });
    const list = on.slice(1).map((p, i) => cone(on[i]!, p, radii[i]!, radii[i + 1]!));
    return (x, y, z) => list.reduce((all, one) => merge(all, one(x, y, z), k), 9);
  };
  const joined = (list: Lump[], k: number): Lump => (x, y, z) => list.reduce((all, one) => merge(all, one(x, y, z), k), 9);

  if (kind === 'short') {
    const [cap, hole] = [shell(0.115), open(0.56, 0.84)];
    // 从一边的头路往另一边扫过去的几绺
    const fringe = joined([
      lock([[-0.4, 0.86], [0.1, 0.84], [0.5, 0.62], [0.74, 0.3]], [0.13, 0.18, 0.15, 0.03]),
      lock([[-0.42, 0.84], [-0.05, 0.74], [0.25, 0.56], [0.46, 0.4]], [0.13, 0.17, 0.13, 0.03]),
      lock([[-0.44, 0.82], [-0.26, 0.68], [-0.06, 0.52], [0.1, 0.42]], [0.12, 0.15, 0.11, 0.03]),
      lock([[-0.44, 0.84], [-0.62, 0.66], [-0.72, 0.44], [-0.74, 0.22]], [0.12, 0.13, 0.1, 0.03]),
    ], 0.035);
    const tuft = joined([cone([-0.2, 0.98, -0.3], [-0.08, 1.16, -0.44], 0.13, 0.06), cone([-0.08, 1.16, -0.44], [0.06, 1.2, -0.56], 0.06, 0.02)], 0.03);
    return (x, y, z) => {
      let d = cap(x, y, z) + comb(x, y, z, 0.016, 13);
      d = carve(d, hole(x, y, z), 0.1);
      d = carve(d, y + 0.52 - 0.6 * ease(0.05, 0.7, z), 0.12); // 后颈剃短，鬓角收上去
      d = carve(d, ears(Math.abs(x), y, z), 0.08);
      return merge(merge(d, fringe(x, y, z), 0.05), tuft(x, y, z), 0.12);
    };
  }
  if (kind === 'bob') {
    const hole = open(0.5, 0.79);
    const bell = egg([0, -0.02, -0.08], [1.16, 1.12, 1.1]);
    const [skirt, inside] = [cone([0, -0.1, -0.1], [0, -0.62, -0.1], 1.12, 1.2), cone([0, -0.2, -0.04], [0, -1.2, -0.04], 0.95, 1.06)];
    return (x, y, z) => {
      let d = merge(bell(x, y, z), skirt(x, y, z), 0.3) + comb(x, y, z, 0.022, 15);
      d = carve(d, y + 0.72 + 0.1 * z, 0.12);
      d = carve(d, hole(x, y, z), 0.09);
      return carve(d, inside(x, y, z), 0.05); // 里面掏空，侧面看得见发帘的厚度
    };
  }
  if (kind === 'bun') {
    // 中分，两边往后拢，脑后偏上扎一个髻
    const [cap, hole] = [shell(0.085), open(0.66, 0.88)];
    const knot = egg([0, 0.98, -0.74], [0.4, 0.36, 0.38]);
    const curtain = joined([
      lock([[0.03, 0.88], [0.3, 0.76], [0.58, 0.5], [0.78, 0.16]], [0.1, 0.15, 0.14, 0.05]),
      lock([[0.03, 0.9], [0.42, 0.82], [0.74, 0.5], [0.88, 0.1]], [0.09, 0.13, 0.13, 0.07]),
    ], 0.03);
    const wisp = lock([[0.78, 0.2], [0.87, -0.12], [0.84, -0.42]], [0.055, 0.05, 0.012]);
    return (x, y, z) => {
      const a = Math.abs(x);
      let d = cap(x, y, z) + 0.014 * Math.sin(Math.atan2(y - 0.3, a + 0.2) * 16 + z * 3);
      d = carve(d, hole(x, y, z), 0.08);
      d = carve(d, y + 0.5 - 0.6 * ease(0.05, 0.7, z), 0.12);
      d = carve(d, ears(a, y, z), 0.08);
      d = merge(merge(d, curtain(a, y, z), 0.04), wisp(a, y, z), 0.05);
      return merge(d, knot(x, y, z) + 0.024 * Math.sin(Math.atan2(y - 0.98, x) * 2 + Math.hypot(x, y - 0.98) * 18), 0.05);
    };
  }
  if (kind === 'curly') {
    const balls: Lump[] = [];
    for (let i = 0; i < 74; i += 1) { // 均匀撒在头上的小团，露出脸的地方不放
      const y = 1 - (i + 0.5) * (1.72 / 74);
      const [w, a] = [Math.sqrt(1 - y * y), i * 2.39996];
      const p: V3 = [Math.sin(a) * w * 1.0, y * 1.02 + 0.1, Math.cos(a) * w * 0.98 - 0.06];
      if (p[2] > 0.18 && p[1] < 0.46 + 0.1 * Math.sin(i * 5)) continue;
      if (p[1] < -0.35) continue;
      balls.push(egg(p, [0.25 + 0.04 * Math.sin(i * 7), 0.24 + 0.04 * Math.sin(i * 11), 0.25]));
    }
    const mass = joined(balls, 0.05);
    const [cap, hole] = [shell(0.06), open(0.5, 0.8)];
    return (x, y, z) => merge(carve(carve(cap(x, y, z), hole(x, y, z), 0.1), y + 0.4, 0.1), mass(x, y, z), 0.05);
  }
  // 秃顶：两鬓和后脑一圈
  const cap = shell(0.12);
  return (x, y, z) => {
    let d = cap(x, y, z) + 0.026 * Math.sin(Math.atan2(x, z) * 17 + Math.sin(y * 7) * 0.8);
    d = carve(d, 0.3 + 0.22 * ease(0.2, -0.9, z) - y, 0.16); // 头顶是光的，后脑比两边高
    d = carve(d, y + 0.5 - 0.35 * ease(-0.3, 0.3, z), 0.12);
    d = carve(d, 0.26 - z, 0.12);
    return carve(d, ears(Math.abs(x), y + 0.05, z), 0.08);
  };
}
