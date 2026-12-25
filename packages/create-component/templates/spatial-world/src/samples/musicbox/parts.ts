/**
 * 零件：齿轮、滚筒、钢片、风扇、木盒。齿轮按齿数咬合，转速由齿数比算出来，镜头贴多近都对得上。
 * 要拆别的机器，gear、meshed 和 metal 可以直接拿走。
 */
import type * as THREE from 'three';
import {hex, type V3} from '../../stage/maths';
import {createSolids} from '../../stage/solids';
import {wood} from '../../stage/surfaces';
import type {Stage} from '../../stage/types';
import {DRUM, onDrum, pinAngle, TIP, toothLength, toothX, type BoxPath} from './path';
import {notes, TEETH} from './song';

type Three = typeof THREE;
type Solid = ReturnType<typeof createSolids>;

/** 金属靠它照见的东西才像金属：头顶一块暖灯片，侧面一条冷的 */
const LAMPS = /* glsl */ `
vec3 lamps(vec3 n, float rough){
  vec3 r = reflect(normalize(vWorld - cameraPosition), n);
  float soft = .06 + rough*.5;
  float above = smoothstep(.62 - soft, .62 + soft, r.y)*smoothstep(.75, .75 - soft*2., abs(r.x + .25));
  float beside = smoothstep(.1 + soft, .1, abs(r.x*.8 - r.z*.45 - .5))*smoothstep(-.35, .15, r.y);
  return vec3(.68, .53, .37)*above + vec3(.3, .44, .66)*beside;
}`;
export const metal = (color: string, roughness: number, lines = '') => ({
  color: hex(color), roughness, metal: 1, declare: LAMPS,
  surface: /* glsl */ `{
    vec4 worn = ownNoise(.9), hair = ownNoise(5.);
    rough += .16*(worn.g - .5) + .08*(hair.b - .5);
    albedo *= .86 + .28*worn.r;
    ${lines}
    glow += albedo*lamps(n, rough)*(1. - rough*.6);
  }`,
});
const BRASS = '#d3a24c';
const STEEL = '#c3ccd6';
/** 车床车过的一圈圈细纹，along 是转轴 */
const turned = (along: string) => `{ float x = ${along}*46.; float cut = stripe(x, .5); albedo *= mix(1., .86 + .28*cut, fadeDetail(x)); }`;

/** 齿轮，转轴朝 x。角度和滚筒一样从正上方量、往 -z 为正，0 度处是一个齿 */
function gear(three: Three, teeth: number, radius: number, width: number, spokes = 0) {
  const depth = (Math.PI * radius) / teeth;
  const shape = new three.Shape();
  for (let i = 0; i < teeth; i += 1) {
    // 一个齿：根、尖、尖、根
    for (const [u, r] of [[-0.29, -1.1], [-0.13, 0.85], [0.13, 0.85], [0.29, -1.1]] as const) {
      const a = ((i + u) / teeth) * Math.PI * 2;
      const at = [Math.cos(a) * (radius + r * depth), Math.sin(a) * (radius + r * depth)] as const;
      if (i || u !== -0.29) shape.lineTo(...at); else shape.moveTo(...at);
    }
  }
  const [inner, outer] = [radius * 0.3, radius - depth * 2.6];
  for (let i = 0; i < spokes; i += 1) {
    const [a, b] = [((i + 0.12) / spokes) * Math.PI * 2, ((i + 0.88) / spokes) * Math.PI * 2];
    const hole = new three.Path();
    hole.absarc(0, 0, outer, a, b, false);
    hole.absarc(0, 0, inner, b - 0.1, a + 0.1, true);
    shape.holes.push(hole);
  }
  const bevel = Math.min(depth * 0.18, width * 0.2);
  const geometry = new three.ExtrudeGeometry(shape, {depth: width - bevel * 2, bevelSize: bevel, bevelThickness: bevel, bevelOffset: -bevel, bevelSegments: 2, curveSegments: 20});
  geometry.translate(0, 0, bevel - width / 2);
  const [x, y, z] = [new three.Vector3(0, 1, 0), new three.Vector3(0, 0, -1), new three.Vector3(-1, 0, 0)];
  return geometry.applyMatrix4(new three.Matrix4().makeBasis(x, y, z));
}
/** 齿轮 a 转到 angle 时，跟它咬合的 b 该转到多少。toward 是从 a 的轴心看 b 在哪个方向 */
export const meshed = (angle: number, a: number, b: number, toward: number) => toward + Math.PI - Math.PI / b - ((angle - toward) * a) / b;

const GEARS = {drum: 48, pinion: 12, wheel: 40, barrel: 60};
const SIDE = {gears: 1.76, wheel: 2.1, barrel: -1.76};
const PITCH = 1.2; // 滚筒齿轮的半径，别的齿轮按齿数比
const BACK = (50 * Math.PI) / 180;
const FRONT = (-82 * Math.PI) / 180;
const from = (angle: number, away: number): [number, number] => [DRUM.y + Math.cos(angle) * away, -Math.sin(angle) * away];
const PINION = from(BACK, PITCH * (1 + GEARS.pinion / GEARS.drum));
const BARREL = from(FRONT, PITCH * (1 + GEARS.barrel / GEARS.drum));
const WHEEL = 0.85;
const WORM = {r: 0.13, z: PINION[1] - WHEEL - 0.14};

export function createParts(stage: Stage) {
  const {three} = stage;
  const all: Solid[] = [];
  const solid = (input: Parameters<typeof createSolids>[1], places: [at: V3, size?: V3, turn?: V3][] = [[[0, 0, 0]]]) => {
    const one = createSolids(stage, {count: places.length, ...input});
    places.forEach(([at, size, turn], i) => one.place(i, at, size, turn));
    one.commit();
    all.push(one);
    return one;
  };
  const rod = (radius: number, length: number, n = 48) => new three.CylinderGeometry(radius, radius, length, n).rotateZ(Math.PI / 2);
  /** 棱角磨圆的方块，真东西没有锋利的边 */
  const block = (w: number, h: number, d: number, r: number) => {
    const geometry = new three.BoxGeometry(w, h, d, 9, 9, 9);
    const [at, normal] = [geometry.attributes.position!, geometry.attributes.normal!];
    const [p, core, inner] = [new three.Vector3(), new three.Vector3(), new three.Vector3(w / 2 - r, h / 2 - r, d / 2 - r)];
    const round = (x: number, half: number, i: number) => { // 把格子挤到边上去，圆角才圆
      const u = Math.round((x / half + 1) * 4.5);
      return Math.sign(u - 4.5) * (inner.getComponent(i) + r * [0, 0.3, 0.6, 0.85, 1][Math.round(Math.abs(u - 4.5) - 0.5)]!);
    };
    for (let i = 0; i < at.count; i += 1) {
      p.set(round(at.getX(i), w / 2, 0), round(at.getY(i), h / 2, 1), round(at.getZ(i), d / 2, 2));
      core.copy(p).clamp(inner.clone().negate(), inner);
      p.sub(core).normalize();
      normal.setXYZ(i, p.x, p.y, p.z);
      core.addScaledVector(p, r);
      at.setXYZ(i, core.x, core.y, core.z);
    }
    return geometry;
  };

  // ---- 滚筒：筒身、钉子、两头的齿轮，装在一个 Group 里一起转
  const drum = new three.Group();
  drum.position.set(0, DRUM.y, 0);
  const local = (x: number, angle: number, r: number): V3 => { const [, y, z] = onDrum(x, angle, r); return [x, y - DRUM.y, z]; };
  const spinning = [
    solid({geometry: new three.CylinderGeometry(DRUM.r, DRUM.r, 2.86, 220, 1).rotateZ(Math.PI / 2), ...metal(BRASS, 0.3, turned('vLocal.x'))}),
    solid({geometry: new three.CylinderGeometry(0.02, 0.026, DRUM.pin * 1.4, 14).translate(0, DRUM.pin * 0.3, 0), ...metal('#e6d3a4', 0.22)},
      notes.map(note => [local(toothX(note.tooth), pinAngle(note.time), DRUM.r), [1, 1, 1], [-pinAngle(note.time), 0, 0]])),
    solid({geometry: gear(three, GEARS.drum, PITCH, 0.16), ...metal('#c08c3a', 0.28, turned('length(vLocal.yz)'))}, [[[SIDE.gears, 0, 0]], [[SIDE.barrel, 0, 0]]]),
    solid({geometry: rod(0.12, 5), ...metal(STEEL, 0.18)}),
  ];
  drum.add(...spinning.map(one => one.mesh));

  // ---- 钢片：一把梳子，从尖上看过去长短不一
  const tooth = new three.BoxGeometry(1, 1, 1, 1, 1, 8).translate(0, 0, 0.5); // 根在 0，尖在 1
  const shape = tooth.attributes.position!;
  for (let i = 0; i < shape.count; i += 1) {
    const u = shape.getZ(i);
    shape.setXYZ(i, shape.getX(i) * (u > 0.94 ? 0.62 : 1), shape.getY(i) * (1.25 - 0.55 * u), u);
  }
  tooth.computeVertexNormals();
  const rings = {uRing: {value: TEETH.map(() => 0)}};
  const steel = metal(STEEL, 0.2);
  const comb = solid({
    geometry: tooth, count: TEETH.length, ...steel, uniforms: rings, pick: i => [i, 0, 0, 0],
    declare: `${LAMPS} uniform float uRing[${TEETH.length}];`,
    surface: `${steel.surface} glow += vec3(1.5, .8, .3)*uRing[int(vPick.x + .5)]*smoothstep(.2, 1., vLocal.z)*.55;`, // 刚响过的那根亮一下，声音就找得到出处
  });
  const slant = Math.atan((toothLength(0) - toothLength(TEETH.length - 1)) / (toothX(TEETH.length - 1) - toothX(0)));
  solid({geometry: block(3, 0.34, 1.1, 0.05), ...metal('#aab4c0', 0.3)}, [[[0.12, DRUM.y - 0.08, -TIP - 1.3 - 0.5], [1, 1, 1], [0, -slant, 0]]]);
  solid({geometry: block(3, 1.5, 0.9, 0.05), ...metal('#8d6a2e', 0.42)}, [[[0.12, DRUM.y - 1, -TIP - 1.9]]]);

  // ---- 齿轮、蜗杆、风扇，和放发条的筒
  const pinion = solid({geometry: gear(three, GEARS.pinion, (PITCH * GEARS.pinion) / GEARS.drum, 0.2), ...metal(STEEL, 0.2)});
  const wheel = solid({geometry: gear(three, GEARS.wheel, WHEEL, 0.1, 5), ...metal(BRASS, 0.26, turned('length(vLocal.yz)'))});
  solid({geometry: rod(0.05, 1.3), ...metal(STEEL, 0.15)}, [[[2, ...PINION]]]);
  const thread = new three.CylinderGeometry(1, 1, 1, 64, 80, true); // 四道螺纹，一圈推过四个齿
  const winding = thread.attributes.position!;
  for (let i = 0; i < winding.count; i += 1) {
    const [x, y, z] = [winding.getX(i), winding.getY(i) * 0.9, winding.getZ(i)];
    const r = WORM.r + 0.045 * Math.tanh(1.6 * Math.cos(4 * Math.atan2(x, z) - (y * GEARS.wheel) / WHEEL));
    winding.setXYZ(i, x * r, y, z * r);
  }
  thread.computeVertexNormals();
  const worm = solid({geometry: thread, ...metal(STEEL, 0.16)});
  const axle = solid({geometry: new three.CylinderGeometry(0.045, 0.045, 2.3, 24), ...metal(STEEL, 0.15)});
  const fan = solid({geometry: block(0.62, 0.62, 0.035, 0.015), count: 2, ...metal('#e2c27a', 0.24)});
  const barrel = [
    solid({geometry: gear(three, GEARS.barrel, (PITCH * GEARS.barrel) / GEARS.drum, 0.14), ...metal('#c08c3a', 0.28, turned('length(vLocal.yz)'))}),
    solid({geometry: rod(1.24, 1.5, 120), ...metal(BRASS, 0.24, turned('vLocal.x'))}),
  ];

  // ---- 底板、支架、螺丝
  solid({geometry: block(5.4, 0.22, 6.4, 0.06), ...metal('#b98d42', 0.36, turned('vLocal.x'))}, [[[0.1, 1.2, 0]]]);
  const stand = new three.Shape();
  stand.moveTo(-0.62, -1.7).lineTo(0.62, -1.7).lineTo(0.42, 0).absarc(0, 0, 0.42, 0, Math.PI, false).lineTo(-0.62, -1.7);
  const plate = new three.ExtrudeGeometry(stand, {depth: 0.06, bevelSize: 0.015, bevelThickness: 0.015, bevelSegments: 2, curveSegments: 24}).rotateY(Math.PI / 2);
  solid({geometry: plate, ...metal('#c9994a', 0.3)}, [[[1.53, DRUM.y, 0]], [[-1.61, DRUM.y, 0]], [[2.35, DRUM.y + 0.01, 0]]]);
  const post = PINION[0] - 1.2;
  solid({geometry: block(0.09, post, 0.42, 0.03), ...metal('#c9994a', 0.3)}, [[[2.42, 1.2 + post / 2 + 0.1, PINION[1]]]]);
  solid({geometry: block(0.7, 0.1, 0.5, 0.03), ...metal('#c9994a', 0.3)}, [[[2.12, PINION[0] - 0.95, WORM.z]], [[2.3, PINION[0] + 0.62, WORM.z]]]);
  solid({geometry: block(0.09, 3.6, 0.42, 0.03), ...metal('#c9994a', 0.3)}, [[[2.62, 2.9, WORM.z]]]);
  // 发蓝的螺丝，开一道槽
  solid({geometry: new three.CylinderGeometry(0.17, 0.18, 0.1, 40), ...metal('#3554a8', 0.2, 'albedo *= 1. - .85*step(abs(vLocal.z), .026)*step(.0, vLocal.y);')},
    [[[-0.75, DRUM.y + 0.13, -TIP - 2.05]], [[0.95, DRUM.y + 0.13, -TIP - 1.5]], [[-2.3, 1.35, 2.8]], [[2.5, 1.35, 2.8]], [[2.5, 1.35, -2.9]], [[-2.3, 1.35, -2.9]]]);

  // ---- 木盒：四面墙和底，盖子绕后面的合页掀开，里面衬绒布
  const walnut = {...wood({color: hex('#38200f'), scale: 0.22}), roughness: 0.34};
  const cloth = {color: hex('#0f2a2b'), roughness: 1, surface: /* glsl */ `{ // 绒布：大片深浅，斜着看边上泛光
    float edge = 1. - max(dot(n, normalize(cameraPosition - vWorld)), 0.);
    albedo *= (.55 + .6*ownNoise(.22).r + .3*(ownNoise(3.).b - .5))*(.75 + 1.6*edge*edge);
  }`};
  const [W, H, L] = [8, 5.9, 9];
  solid({geometry: block(W, H, 0.4, 0.08), ...walnut}, [[[0, H / 2, L / 2]], [[0, H / 2, -L / 2]]]);
  solid({geometry: block(0.4, H, L, 0.08), ...walnut}, [[[W / 2, H / 2, 0]], [[-W / 2, H / 2, 0]]]);
  solid({geometry: new three.BoxGeometry(1, 1, 1), ...cloth}, [
    [[0, 0.5, 0], [W - 0.4, 0.4, L - 0.4]], [[0, H / 2, L / 2 - 0.22], [W - 0.4, H - 0.3, 0.06]], [[0, H / 2, 0.22 - L / 2], [W - 0.4, H - 0.3, 0.06]],
    [[W / 2 - 0.22, H / 2, 0], [0.06, H - 0.3, L - 0.4]], [[0.22 - W / 2, H / 2, 0], [0.06, H - 0.3, L - 0.4]]]);
  const lid = new three.Group();
  lid.position.set(0, H + 0.02, -L / 2 - 0.1);
  const [LW, LL] = [W + 0.4, L + 0.4];
  const cover = [
    solid({geometry: block(LW, 0.4, LL, 0.12), ...walnut}, [[[0, 0.3, LL / 2]]]),
    solid({geometry: new three.BoxGeometry(1, 1, 1), ...cloth}, [[[0, 0.09, LL / 2], [LW - 1.1, 0.06, LL - 1.1]]]),
    solid({geometry: block(LW - 0.6, 0.03, 0.05, 0.01), ...metal(BRASS, 0.25)}, [[[0, 0.04, 0.55]], [[0, 0.04, LL - 0.55]]]),
  ];
  lid.add(...cover.map(one => one.mesh));

  const inside = new Set([...spinning, ...cover]);
  return {
    all,
    objects: [drum, lid, ...all.filter(one => !inside.has(one)).map(one => one.mesh)],
    update(path: BoxPath, t: number) {
      const turn = path.turnAt(t);
      drum.rotation.x = -turn;
      lid.rotation.x = -path.lidAt(t);
      TEETH.forEach((_, i) => {
        const {bend, ring} = path.toothAt(i, t);
        const length = toothLength(i);
        comb.place(i, [toothX(i), DRUM.y, -TIP - length], [0.116, 0.05, length], [-bend / length, 0, 0]);
        rings.uRing.value[i] = ring;
      });
      comb.commit();
      const small = meshed(turn, GEARS.drum, GEARS.pinion, BACK);
      pinion.place(0, [SIDE.gears, ...PINION], [1, 1, 1], [-small, 0, 0]);
      wheel.place(0, [SIDE.wheel, ...PINION], [1, 1, 1], [-small, 0, 0]);
      const spin = small * 10 + Math.PI / 4; // 大轮走一个齿，蜗杆转四分之一圈
      worm.place(0, [SIDE.wheel, PINION[0], WORM.z], [1, 1, 1], [0, spin, 0]);
      axle.place(0, [SIDE.wheel, PINION[0] + 0.55, WORM.z], [1, 1, 1], [0, spin, 0]);
      for (const side of [0, 1]) {
        const a = spin + side * Math.PI;
        fan.place(side, [SIDE.wheel + Math.cos(a) * 0.36, PINION[0] + 1.15, WORM.z - Math.sin(a) * 0.36], [1, 1, 1], [0, a, 0.0]);
      }
      const spring = meshed(turn, GEARS.drum, GEARS.barrel, FRONT);
      barrel[0]!.place(0, [SIDE.barrel, ...BARREL], [1, 1, 1], [-spring, 0, 0]);
      barrel[1]!.place(0, [SIDE.barrel + 0.85, ...BARREL], [1, 1, 1], [-spring, 0, 0]);
      for (const one of [pinion, wheel, worm, axle, fan, ...barrel]) one.commit();
    },
    dispose() { for (const one of all) one.dispose(); },
  };
}
