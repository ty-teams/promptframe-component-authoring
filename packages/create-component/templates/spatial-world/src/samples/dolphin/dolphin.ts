/**
 * 一条宽吻海豚，两米五长。身子每一节都落在它刚才游过的路上，所以跳起来、扎下去时自己会弯；尾巴再上下打水。一个单位一米。
 *
 *   const one = createDolphin(stage, SUNK_GLSL);        不下水就不传第二个
 *   objects: one.solids.map(part => part.mesh)，也交给 createShadow
 *   one.update(t => flight.pose(t), [0, 0, 0], t, 0);   路线、往旁边挪多少、时间、打水的拍子错开多少
 *
 * 脸像不像，看四处，换成别的动物也先核这四处：
 *   额头鼓起来，和长嘴之间有一道明显的折；嘴缝从嘴尖一直走到眼睛前面，末了往上翘；眼睛在嘴角后面一点、几乎一样高，鼓在外面、是亮的；下巴比上面浅。
 * 皮不像塑料，靠三层颜色慢慢过渡（背深、腰灰、肚子白）、眼睛到额头那道暗纹、浅浅的旧划痕，和湿的时候才亮、下了水就不反光。
 */
import type * as THREE from 'three';
import type {Flight} from '../../stage/flight';
import {add, curve, ease, mix, scale, type V3} from '../../stage/maths';
import {createSolids, type Matter} from '../../stage/solids';
import type {Stage} from '../../stage/types';

export const LONG = 2.5;

/** 一圈一圈的截面连成一个壳。at 给第 r 圈、转到 a 的那一点；圈往 +z 走，a 从 +x 转向 +y */
export function loft(three: typeof THREE, rings: number, spokes: number, at: (r: number, a: number) => V3) {
  const [position, index]: number[][] = [[], []];
  for (let r = 0; r < rings; r += 1) for (let s = 0; s < spokes; s += 1) {
    position.push(...at(r, (s / spokes) * Math.PI * 2));
    if (r) { const [a, b] = [r * spokes + s, r * spokes + ((s + 1) % spokes)]; index.push(a, a - spokes, b, b, a - spokes, b - spokes); }
  }
  const geometry = new three.BufferGeometry();
  geometry.setAttribute('position', new three.Float32BufferAttribute(position, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

// ------------------------------------------------------------ 外形。单位是身长，u 从嘴尖 NOSE 到尾巴 1
const ROWS: [u: number, wide: number, tall: number, lift: number][] = [
  [0.016, 0.0008, 0.0008, -0.0175], [0.02, 0.0105, 0.0085, -0.0175], [0.031, 0.0175, 0.014, -0.0178], [0.055, 0.0215, 0.0185, -0.0172], [0.074, 0.0262, 0.023, -0.0142], [0.088, 0.034, 0.0325, -0.0085], [0.103, 0.0445, 0.0452, -0.001],
  [0.128, 0.0555, 0.0575, 0.003], [0.165, 0.0665, 0.07, 0.0035], [0.23, 0.0805, 0.087, 0.0005], [0.34, 0.088, 0.1, -0.0015], [0.47, 0.081, 0.096, 0.001], [0.62, 0.058, 0.076, 0.006], [0.76, 0.034, 0.053, 0.009], [0.88, 0.018, 0.034, 0.007], [0.95, 0.0125, 0.02, 0.003], [1, 0.004, 0.005, 0],
];
const [wide, tall, lift] = [1, 2, 3].map(k => curve(ROWS.map(row => row[0]), ROWS.map(row => row[k]!))) as [(u: number) => number, (u: number) => number, (u: number) => number];
const NOSE = 0.016;
const EYE = {u: 0.139, up: -0.03}, near = (x: number, wide_: number) => Math.exp(-((x / wide_) ** 2));
/** 第 u 处转到 a 的皮肤，离脊梁往右、往上多少 */
const skinAt = (u: number, a: number): [number, number] => {
  const [c, s] = [Math.cos(a), Math.sin(a)], [w, h] = [wide(u), tall(u)];
  let [x, y] = [w * c, h * s + lift(u)];
  const top = Math.max(0, s);
  y += 0.0105 * near(u - 0.112, 0.021) * top ** 1.5 - 0.0042 * near(u - 0.0835, 0.0062) * top;                          // 额头鼓起来，和嘴之间一道折
  x *= 1 - 0.13 * ease(0.6, 0.85, u) * Math.abs(s) + 0.05 * near(u - 0.05, 0.04) * near(s + 0.12, 0.35);                  // 尾柄上下是棱；嘴边有唇
  const ball = near(Math.hypot((u - EYE.u) * 1, (s - EYE.up) * h), 0.0125);
  x += Math.sign(c) * 0.0034 * ball;                                                                                   // 眼睛鼓在外面
  y -= 0.004 * near(u - 0.055, 0.045) * Math.max(0, -s) ** 2;                                                           // 下巴
  return [x, y];
};

const HIDE_GLSL = /* glsl */ `{
  float u = vSkin.x, y = vSkin.y, side = sign(vSkin.z), soft = texture2D(uNoise, vec2(u*1.3, y*.21 + side*.17)).g - .5, fine = texture2D(uNoise, vec2(u*7.1, y*.83 + side*.31)).g - .5;
  // 背深、腰灰、肚子白，两条交界都是慢慢化开的；背鳍底下那一片深色往下垂
  float drape = .34*exp(-pow((u - .47)/.17, 2.)) - .22*exp(-pow((u - .66)/.1, 2.)), h = y + .3*soft + .06*fine;
  vec3 back = vec3(.052, .063, .076), flank = vec3(.165, .188, .208), belly = vec3(.56, .535, .505);
  float white = smoothstep(-.1, -.5, h + .3*smoothstep(.62, .85, u) - .16*smoothstep(.2, .02, u));
  albedo = mix(flank, back, smoothstep(.12, .72, h + drape + .18*smoothstep(.7, .95, u)));
  albedo = mix(albedo, belly, white);
  // 嘴：上面灰、下面浅，中间一道细缝，走到眼睛前面往上翘
  float lip = -.2 - .04*smoothstep(.02, .09, u) + .2*smoothstep(.092, .117, u), off = y - lip, beak = smoothstep(.1, .075, u), jaw = smoothstep(.122, .1, u);
  albedo = mix(albedo, mix(vec3(.115, .13, .145), belly*.82, smoothstep(.04, -.16, off + .1*fine)), beak*.85);
  float thin = max(fwidth(off), .02), line = exp(-pow(off/max(thin, .045), 2.))*jaw*smoothstep(.0175, .022, u);
  albedo *= 1. - .82*line;
  n = leaned(n, vec3(0., y, 0.), vec3(0., -.0035*off/.02*exp(-pow(off/.09, 2.))*jaw, 0.));
  // 眼睛周围暗一圈，一道暗纹从眼睛连到额头折的地方
  vec2 eye = vec2(u - ${EYE.u}, (y - ${EYE.up.toFixed(3)})*.062); float d = length(eye*vec2(1., 1.25));
  albedo = mix(albedo, vec3(.03, .036, .043), .85*smoothstep(.0125, .0065, d));
  float stripe_ = exp(-pow((y - (-.03 + (u - .139)*-6.))/.13, 2.))*smoothstep(.084, .098, u)*smoothstep(.14, .13, u); albedo = mix(albedo, back*1.1, .55*stripe_);
  float lid = abs(length(eye*vec2(1., 1.5)) - .0102); albedo *= 1. - .35*smoothstep(.0012, .0004, lid);
  // 头顶的喷水孔
  vec2 hole = vec2((u - .152)*1.1, vSkin.z*.066); float blow = length(hole - vec2(-.004*cos(hole.y*160.), 0.)); albedo *= 1. - .85*smoothstep(.0045, .0025, abs(hole.x + .3*abs(hole.y)))*step(abs(hole.y), .0085)*step(0., y);
  // 浅浅的旧划痕：几道一组，顺着身子斜过去
  vec2 sc = vec2(u*9. + y*1.7*side, y*2.4); float many = smoothstep(.62, .7, texture2D(uNoise, sc*.09 + side*.4).r); float rake = pow(abs(sin((sc.x*.35 + sc.y*2.6)*7. + 2.*soft)), 60.);
  albedo += .055*rake*many*(1. - white)*smoothstep(.16, .24, u);
  albedo *= .93 + .16*fine + .1*soft;
  float under = smoothstep(.02, -.25, vWorld.y); rough = mix(.24 + .22*(fine + .5), .72, under);      // 出了水才是亮的
}`;

export function createDolphin(stage: Stage, wet = '') {
  const {three} = stage, [RINGS, SPOKES] = [150, 72];
  const put = (matter: Matter, count = 1) => createSolids(stage, {...matter, count});
  const spotOf = (r: number) => mix(NOSE, 1, (r / (RINGS - 1)) ** 1.55);                                                               // 头那边密得多
  const body = loft(three, RINGS, SPOKES, (r, a) => [Math.cos(a), Math.sin(a), r]);
  const skin = new Float32Array(RINGS * SPOKES * 3), shell = new Float32Array(RINGS * SPOKES * 2);
  for (let r = 0; r < RINGS; r += 1) for (let s = 0; s < SPOKES; s += 1) { const a = (s / SPOKES) * Math.PI * 2, k = r * SPOKES + s; skin.set([spotOf(r), Math.sin(a), Math.cos(a)], k * 3); shell.set(skinAt(spotOf(r), a), k * 2); }
  body.setAttribute('aSkin', new three.BufferAttribute(skin, 3));
  const torso = put({geometry: body, color: [0.1, 0.12, 0.14], roughness: 0.3, surface: `${HIDE_GLSL} ${wet}`});

  /** 一片鳍：往 x 方向伸出去，rows 是 [伸出多远, 前缘 z, 前后多宽, 厚] */
  const fin = (one: [number, number, number, number][], both: boolean) => {
    const shape = [0, 1, 2, 3].map(k => curve(one.map((_, i) => i), one.map(row => row[k]!)));
    const half = Array.from({length: 34}, (_, i) => shape.map(f => f((i / 33) * (one.length - 1))) as [number, number, number, number]);
    const all = both ? [...half.slice(1).reverse().map(([x, ...rest]) => [-x, ...rest] as [number, number, number, number]), ...half] : half;
    return loft(three, all.length, 36, (r, a) => { const [x, lead, chord, thick] = all[r]!, u = (1 - Math.cos(a)) / 2; return [x, (a < Math.PI ? 1 : -1) * 2.6 * Math.sqrt(u) * (1 - u) * thick * 0.5, lead + chord * u]; });
  };
  const dark = {color: [0.056, 0.067, 0.08] as V3, roughness: 0.32, surface: `{ vec4 g = ownNoise(1.7); albedo *= .82 + .36*g.g; rough = mix(rough + .2*(g.b - .5), .72, smoothstep(.02, -.25, vWorld.y)); } ${wet}`};
  const flukes = put({geometry: fin([[0, -0.15, 0.2, 0.05], [0.05, -0.12, 0.235, 0.042], [0.12, -0.07, 0.235, 0.031], [0.21, 0.02, 0.18, 0.02], [0.29, 0.115, 0.105, 0.011], [0.345, 0.2, 0.03, 0.004], [0.355, 0.225, 0.004, 0.001]], true), ...dark});
  const dorsal = put({geometry: fin([[-0.03, -0.26, 0.52, 0.07], [0.02, -0.2, 0.41, 0.052], [0.09, -0.11, 0.3, 0.036], [0.17, 0.005, 0.2, 0.023], [0.23, 0.11, 0.115, 0.012], [0.262, 0.19, 0.045, 0.005], [0.268, 0.225, 0.006, 0.001]], false).rotateZ(Math.PI / 2), ...dark});
  const paddle: [number, number, number, number][] = [[-0.07, -0.09, 0.19, 0.075], [0.05, -0.085, 0.2, 0.052], [0.14, -0.035, 0.185, 0.034], [0.24, 0.045, 0.14, 0.02], [0.32, 0.135, 0.08, 0.01], [0.365, 0.205, 0.025, 0.004], [0.37, 0.22, 0.004, 0.001]];
  const arms = put({geometry: fin(paddle, false), ...dark}, 2);
  const eyes = put({geometry: new three.SphereGeometry(0.0205, 28, 20), color: [0.012, 0.009, 0.007], roughness: 0.07, surface: `glow = (uZenith + uHorizon*.5)*.12*smoothstep(.5, .95, n.y); ${wet}`}, 2);

  const positions = body.getAttribute('position') as THREE.BufferAttribute;
  const turned = (front: V3, up: V3, right: V3): V3 => [Math.atan2(front[1], -front[2]), Math.asin(Math.max(-1, Math.min(1, -front[0]))), Math.atan2(-up[0], right[0])];
  return {
    solids: [torso, flukes, dorsal, arms, eyes],
    update(swim: (t: number) => ReturnType<Flight['pose']>, aside: V3, t: number, phase: number) {
      const now = swim(t), sunk = ease(0.6, -0.6, now.at[1]);
      /** 身上第 u 处的脊梁在哪。头几乎不动，越往后摆得越大 */
      const spine = (u: number) => {
        const pose = swim(t + ((0.4 - u) * LONG) / now.speed), beat = LONG * (0.008 + 0.082 * u ** 2.2) * mix(0.3, 1, sunk) * Math.sin(t * 9 + phase - u * 3.2);
        return {...pose, at: add(add(pose.at, aside), scale(pose.up, beat))};
      };
      for (let r = 0; r < RINGS; r += 1) {
        const {at, up, right} = spine(spotOf(r));
        for (let s = 0; s < SPOKES; s += 1) {
          const k = r * SPOKES + s, x = shell[k * 2]! * LONG, y = shell[k * 2 + 1]! * LONG;
          positions.setXYZ(k, at[0] + right[0] * x + up[0] * y, at[1] + right[1] * x + up[1] * y, at[2] + right[2] * x + up[2] * y);
        }
      }
      positions.needsUpdate = true;
      body.computeVertexNormals();
      /** 装在身上第 u 处，顺着那里的朝向 */
      const mount = (u: number, high: number) => {
        const [here, a, b] = [spine(u), spine(u - 0.03), spine(u + 0.03)];
        const way: V3 = [a.at[0] - b.at[0], a.at[1] - b.at[1], a.at[2] - b.at[2]], front = scale(way, 1 / Math.hypot(...way)), right = here.right;
        const up: V3 = [right[1] * front[2] - right[2] * front[1], right[2] * front[0] - right[0] * front[2], right[0] * front[1] - right[1] * front[0]];
        return {at: add(here.at, scale(up, high * LONG)), front, up, right};
      };
      const tail = mount(0.985, 0), back = mount(0.475, 0.09), chest = mount(0.25, -0.05), face = mount(EYE.u, 0);
      flukes.place(0, tail.at, [1, 1, 1], turned(tail.front, tail.up, tail.right));
      dorsal.place(0, back.at, [1, 1, 1], turned(back.front, back.up, back.right));
      // 胸鳍往外往下斜着张开，左边那片是右边的镜像
      [1, -1].forEach((side, i) => {
        const droop = 0.72 + 0.1 * Math.sin(t * 2.1 + phase + i), across = add(scale(chest.right, Math.cos(droop) * side), scale(chest.up, -Math.sin(droop)));
        const over: V3 = [across[1] * chest.front[2] - across[2] * chest.front[1], across[2] * chest.front[0] - across[0] * chest.front[2], across[0] * chest.front[1] - across[1] * chest.front[0]];
        arms.place(i, add(chest.at, scale(chest.right, side * 0.056 * LONG)), [1, 1, 1], turned(chest.front, over, across));
        const [x, y] = skinAt(EYE.u, side > 0 ? Math.asin(EYE.up) : Math.PI - Math.asin(EYE.up));
        eyes.place(i, add(face.at, add(scale(face.right, (x - side * 0.0052) * LONG), scale(face.up, y * LONG))), [0.62, 0.86, 1], turned(face.front, face.up, face.right));
      });
      for (const one of [torso, flukes, dorsal, arms, eyes]) one.commit();
    },
    dispose() { for (const one of [torso, flukes, dorsal, arms, eyes]) one.dispose(); },
  };
}
