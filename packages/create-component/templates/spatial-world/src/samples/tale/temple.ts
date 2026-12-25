/** 山里那座庙：红柱青瓦，点着一盏灯，一个泥塑的胖和尚在讲故事。原点在地面正中，朝 +z 开口。 */
import {mix, type V3} from '../../stage/maths';
import {createSolids, type Solids} from '../../stage/solids';
import type {Stage} from '../../stage/types';
import {createClay, createLamp, type Clay} from './clay';

const SKIN: V3 = [0.62, 0.36, 0.22];
const ROBE: V3 = [0.56, 0.3, 0.06];
const ROBE_DARK: V3 = [0.25, 0.115, 0.03];
const GREY: V3 = [0.23, 0.225, 0.22];
const WOOD: V3 = [0.16, 0.065, 0.028];
const RED: V3 = [0.4, 0.028, 0.014];
const GOLD: V3 = [0.95, 0.6, 0.2];
const BLACK: V3 = [0.02, 0.014, 0.012];
const WHITE: V3 = [0.8, 0.77, 0.72];

/** 和尚坐在哪，书摊在哪 */
export const MONK: V3 = [0, 0.14, -0.55];
export const BOOK = {at: [0, 0.79, 0.19] as V3, el: 14, size: 0.98 / 14};

/** 蜷着打盹的猫 */
export function sculptCat(three: Stage['three'], c: Clay, cat: V3) {
  const FUR: V3 = [0.42, 0.2, 0.065];
  c.ball(FUR, [0.25, 0.15, 0.19], {at: [cat[0], cat[1] + 0.13, cat[2]]});
  c.ball(FUR, [0.115, 0.1, 0.105], {at: [cat[0] - 0.2, cat[1] + 0.13, cat[2] + 0.1]});
  for (const s of [-1, 1]) c.add(new three.ConeGeometry(0.04, 0.09, 12), FUR, {at: [cat[0] - 0.2 + s * 0.055, cat[1] + 0.235, cat[2] + 0.1], turn: [0, 0, -s * 0.25]});
  c.limb(
    FUR,
    [[cat[0] + 0.2, cat[1] + 0.08, cat[2] - 0.04], [cat[0] + 0.2, cat[1] + 0.05, cat[2] + 0.17], [cat[0] - 0.02, cat[1] + 0.05, cat[2] + 0.22]],
    [0.045, 0.045, 0.03],
  );
}
/** 盘腿坐着的和尚，不带头 */
export function sculptMonk(c: Clay) {
  c.turned(ROBE, [[0, 0], [0.6, 0], [0.7, 0.07], [0.66, 0.26], [0.55, 0.5], [0.47, 0.72], [0.36, 0.92], [0.2, 1.02], [0, 1.03]], {size: [1, 1, 0.86]});
  c.ball(ROBE, [0.42, 0.34, 0.34], {at: [0, 0.48, 0.16]});
  c.limb(ROBE, [[-0.62, 0.17, 0.02], [-0.42, 0.15, 0.42], [0.05, 0.13, 0.5]], [0.17, 0.19, 0.12]);
  c.limb(ROBE, [[0.62, 0.17, 0.02], [0.42, 0.16, 0.4], [-0.05, 0.15, 0.54]], [0.17, 0.19, 0.12]);
  // 斜披的袈裟
  c.limb(ROBE_DARK, [[0.34, 0.93, 0.03], [0.17, 0.84, 0.3], [-0.12, 0.6, 0.44], [-0.42, 0.34, 0.33], [-0.6, 0.2, 0.02]], [0.06, 0.1, 0.11, 0.1, 0.08]);
  c.limb(ROBE_DARK, [[0.34, 0.93, 0.02], [0.3, 0.8, -0.24], [0, 0.55, -0.42], [-0.45, 0.28, -0.3]], [0.06, 0.12, 0.13, 0.1]);
  for (const s of [-1, 1]) {
    c.limb(ROBE, [[s * 0.3, 0.88, 0], [s * 0.56, 0.62, 0.12], [s * 0.6, 0.5, 0.36], [s * 0.54, 0.55, 0.6]], [0.14, 0.17, 0.17, 0.19]);
    c.ball(SKIN, [0.07, 0.085, 0.075], {at: [s * 0.53, 0.6, 0.72]});
    for (let k = 0; k < 4; k += 1) c.ball(SKIN, [0.05, 0.02, 0.022], {at: [s * 0.505, 0.655 - k * 0.036, 0.785]});
  }
  for (let i = 0; i < 27; i += 1) {
    const a = (i / 27) * Math.PI * 2;
    c.ball([0.13, 0.045, 0.02], 0.034, {at: [Math.sin(a) * 0.26, 0.86 - 0.17 * Math.cos(a) - 0.04, 0.12 + 0.2 * Math.cos(a) + 0.03], rough: 0.3});
  }
}
/** 和尚的头，原点在脖子 */
export function sculptMonkHead(c: Clay) {
  c.ball(SKIN, [0.31, 0.3, 0.29], {at: [0, 0.27, 0]});
  c.ball(SKIN, [0.255, 0.17, 0.2], {at: [0, 0.16, 0.09]}); // 双下巴
  for (const s of [-1, 1]) {
    c.ball(SKIN, [0.04, 0.105, 0.05], {at: [s * 0.31, 0.22, 0]});
    c.ball(SKIN, [0.035, 0.045, 0.04], {at: [s * 0.312, 0.125, 0.01]});
    c.ball([0.68, 0.3, 0.19], [0.075, 0.06, 0.05], {at: [s * 0.155, 0.2, 0.23]});
    c.limb(BLACK, [[s * 0.06, 0.283, 0.282], [s * 0.11, 0.312, 0.272], [s * 0.165, 0.282, 0.245]], [0.007, 0.013, 0.007]); // 笑眯眯的眼
    c.limb(WHITE, [[s * 0.045, 0.36, 0.285], [s * 0.12, 0.385, 0.262], [s * 0.2, 0.345, 0.225], [s * 0.245, 0.24, 0.205]], [0.012, 0.028, 0.022, 0.006]); // 长寿眉
  }
  c.ball(SKIN, [0.045, 0.04, 0.045], {at: [0, 0.235, 0.3]});
  for (const x of [-0.075, -0.038, 0, 0.038, 0.075])
    c.limb(
      WHITE,
      [[x * 0.9, 0.055 + Math.abs(x) * 0.25, 0.262 - Math.abs(x) * 0.2], [x, -0.05, 0.285 - Math.abs(x) * 0.3], [x * 0.55, -0.2 + Math.abs(x) * 0.9, 0.262]],
      [0.03, 0.034, 0.004],
    );
}

export function createTemple(stage: Stage, flick: (t: number) => number) {
  const {three} = stage;
  const lamp = createLamp(stage, {
    at: [-1.12, 1.32, 0.06],
    color: [4.6, 2.35, 0.85],
    balls: [
      [0, MONK[1] + 1.36, MONK[2] + 0.02, 0.3],
      [0, MONK[1] + 0.62, MONK[2] - 0.02, 0.46],
      [0, MONK[1] + 0.2, MONK[2], 0.62],
      [-1.0, 0.56, 1.5, 0.2],
      [1.02, 0.56, 1.42, 0.2],
    ],
  });
  const clayLook = {declare: lamp.declare, uniforms: lamp.uniforms};
  const LACQUER = 'vec4 g = homeNoise(.7); albedo *= .8 + .4*g.g; n = homeBump(n, 2.3, .0025); glow = albedo*(1. - metal*.4)*lamp(vHome, nHome);';
  const CLAY = 'vec4 g = homeNoise(1.7); if (glow.r < .01) { albedo *= .86 + .26*g.g; n = homeBump(n, 1.7, .012); glow = albedo*(1. - metal*.4)*lamp(vHome, nHome); }';

  // ---------------------------------------------------------------- 屋子
  const house = createClay(three);
  house.block(GREY, [6.6, 0.5, 4.8], {at: [0, -0.25, 0]}, 0.05);
  for (let i = 0; i < 4; i += 1) house.block([0.2, 0.195, 0.19], [2.6, 0.17, 0.36], {at: [0, -0.1 - i * 0.16, 2.55 + i * 0.32]}, 0.03);
  house.block([0.2, 0.08, 0.032], [6.0, 0.05, 4.3], {at: [0, 0.02, -0.05], rough: 0.42}, 0.02); // 木地板
  for (const x of [-2.75, -0.98 * 1.55, 0.98 * 1.55, 2.75])
    for (const z of [1.85, -1.95]) {
      house.turned(RED, [[0.16, 0], [0.155, 0.3], [0.15, 1.6], [0.14, 2.9]], {at: [x, 0.04, z], rough: 0.4}, 28);
      house.turned(GREY, [[0.27, 0], [0.28, 0.07], [0.21, 0.17], [0.17, 0.2]], {at: [x, 0.02, z]}, 28);
    }
  house.block([0.36, 0.25, 0.14], [5.7, 2.9, 0.12], {at: [0, 1.48, -2.02], rough: 0.95}, 0.02); // 后墙
  for (const s of [-1, 1]) house.block([0.33, 0.23, 0.13], [0.12, 2.9, 3.7], {at: [s * 2.82, 1.48, -0.1], rough: 0.95}, 0.02);
  for (const z of [1.85, -1.95]) {
    house.block(RED, [6.3, 0.26, 0.17], {at: [0, 2.86, z], rough: 0.45}, 0.03);
    house.block([0.05, 0.16, 0.13], [6.1, 0.2, 0.13], {at: [0, 2.6, z], rough: 0.5}, 0.03);
    for (let i = 0; i < 13; i += 1) house.block(i % 2 ? [0.05, 0.17, 0.14] : [0.5, 0.3, 0.07], [0.16, 0.2, 0.5], {at: [-2.88 + i * 0.48, 3.06, z + 0.05]}, 0.03); // 斗拱
  }
  for (const s of [-1, 1]) house.block(RED, [0.17, 0.26, 4.0], {at: [s * 2.78, 2.86, -0.05], rough: 0.45}, 0.03);
  house.block([0.09, 0.035, 0.014], [6.0, 0.06, 4.2], {at: [0, 3.02, 0]}, 0.01); // 天花
  house.block([0.06, 0.025, 0.012], [1.7, 0.5, 0.07], {at: [0, 2.72, 1.99], turn: [0.16, 0, 0], rough: 0.4}, 0.03); // 匾
  house.block(GOLD, [1.78, 0.04, 0.09], {at: [0, 2.96, 2.03], metal: true, rough: 0.35}, 0.01);
  house.block(GOLD, [1.78, 0.04, 0.09], {at: [0, 2.48, 1.96], metal: true, rough: 0.35}, 0.01);
  const body = house.build(stage, LACQUER, clayLook);

  // 屋顶：四面坡，檐角翘起来
  const [W, D, H, R] = [4.35, 3.35, 1.95, 1.9];
  const grid = new three.PlaneGeometry(2, 2, 120, 90);
  const p = grid.getAttribute('position');
  for (let i = 0; i < p.count; i += 1) {
    const [x, z] = [p.getX(i) * W, p.getY(i) * D];
    const t = Math.max(Math.abs(z) / D, (Math.abs(x) - R) / (W - R), 0);
    const corner = (Math.abs(x) / W) ** 5 * (Math.abs(z) / D) ** 5;
    p.setXYZ(i, x * (1 + 0.05 * corner), H * (1 - t) ** 1.45 + 0.75 * corner, z * (1 + 0.05 * corner));
  }
  grid.computeVertexNormals();
  {
    const n = grid.getAttribute('normal');
    if (n.getY(Math.floor(p.count / 2)) < 0) {
      grid.setIndex(Array.from(grid.index!.array).reverse());
      grid.computeVertexNormals();
    }
  }
  const roof = createSolids(stage, {
    geometry: grid,
    color: [0.05, 0.075, 0.08],
    roughness: 0.45,
    thin: true,
    uniforms: lamp.uniforms,
    declare: lamp.declare,
    surface: /* glsl */ `
      vec3 q = vHome; float hip = (abs(q.x) - ${R.toFixed(2)})/${(W - R).toFixed(2)}, front = abs(q.z)/${D.toFixed(2)};
      float u = front > hip ? q.x : q.z, down = max(front, hip);
      float wave = abs(fract(u*4.6) - .5)*2.; float tile = fract(down*13.);
      float keep = fadeDetail(u*4.6);
      vec3 along = front > hip ? vec3(1., 0., 0.) : vec3(0., 0., 1.);
      if (gl_FrontFacing) {
        n = normalize(n + along*cos(u*4.6*6.2832)*.75*keep);
        albedo = mix(vec3(.05, .072, .075), vec3(.10, .125, .12), wave*keep)*(.6 + .5*smoothstep(0., .25, tile))*(.75 + .5*homeNoise(.9).g);
        float edge = smoothstep(.965, .985, down); albedo = mix(albedo, vec3(.55, .33, .09), edge);
      } else { albedo = vec3(.16, .05, .02); glow = albedo*.05; }`,
  });
  const ridges = createClay(three);
  ridges.limb(
    [0.045, 0.06, 0.062],
    [[-R - 0.55, H + 0.42, 0], [-R, H + 0.13, 0], [0, H + 0.06, 0], [R, H + 0.13, 0], [R + 0.55, H + 0.42, 0]],
    [0.07, 0.13, 0.13, 0.13, 0.07],
    {rough: 0.5},
  );
  ridges.ball(GOLD, [0.13, 0.17, 0.13], {at: [0, H + 0.3, 0], metal: true, rough: 0.3});
  ridges.ball(GOLD, [0.07, 0.12, 0.07], {at: [0, H + 0.5, 0], metal: true, rough: 0.3});
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      const line = Array.from({length: 9}, (_, i): V3 => {
        const t = i / 8;
        const [x, z] = [R + (W - R) * t, D * t];
        const corner = (x / W) ** 5 * t ** 5;
        return [sx * x * (1 + 0.05 * corner), H * (1 - t) ** 1.45 + 0.75 * corner + 0.05, sz * z * (1 + 0.05 * corner)];
      });
      const tip = line[8]!;
      ridges.limb([0.045, 0.06, 0.062], [...line, [tip[0] * 1.03, tip[1] + 0.22, tip[2] * 1.03]], [0.1, 0.1, 0.1, 0.085, 0.03], {rough: 0.5});
      // 檐下的铃
      ridges.turned(GOLD, [[0.0, 0.16], [0.035, 0.14], [0.05, 0.05], [0.075, 0]], {at: [tip[0] * 0.985, tip[1] - 0.3, tip[2] * 0.985], metal: true, rough: 0.35}, 20);
    }
  const ridge = ridges.build(stage, 'albedo *= .8 + .4*homeNoise(1.1).g;');
  roof.place(0, [0, 3.16, 0]);
  ridge.place(0, [0, 3.16, 0]);

  // ---------------------------------------------------------------- 摆设：蒲团、灯、猫
  const things = createClay(three);
  const cushion = (at: V3, r: number, color: V3) => {
    things.turned(color, [[0, 0], [r * 0.9, 0], [r, 0.05], [r * 0.98, 0.11], [r * 0.8, 0.15], [0, 0.15]], {at, rough: 0.9});
  };
  cushion([MONK[0], 0.03, MONK[2]], 0.86, [0.33, 0.17, 0.05]);
  cushion([-1.0, 0.03, 1.5], 0.42, [0.26, 0.14, 0.05]);
  cushion([1.02, 0.03, 1.42], 0.42, [0.26, 0.14, 0.05]);
  things.turned(
    GOLD,
    [
      [0.2, 0],
      [0.19, 0.03],
      [0.05, 0.07],
      [0.022, 0.2],
      [0.022, 0.6],
      [0.04, 0.63],
      [0.022, 0.67],
      [0.022, 1.1],
      [0.05, 1.13],
      [0.13, 1.2],
      [0.14, 1.215],
      [0.1, 1.2],
      [0, 1.18],
    ],
    {at: [-1.12, 0.04, 0.06], metal: true, rough: 0.32},
    32,
  );
  // 供桌、花瓶、经卷
  things.block(WOOD, [1.9, 0.07, 0.5], {at: [0.0, 0.92, -1.66], rough: 0.4}, 0.02);
  for (const s of [-1, 1]) things.block(WOOD, [0.09, 0.9, 0.42], {at: [s * 0.86, 0.47, -1.66], rough: 0.4}, 0.02);
  things.turned(
    [0.09, 0.22, 0.24],
    [[0, 0], [0.09, 0], [0.13, 0.12], [0.12, 0.24], [0.05, 0.33], [0.045, 0.4], [0.07, 0.43]],
    {at: [0.72, 0.955, -1.64], rough: 0.2},
    32,
  );
  for (const [i, x] of [-0.8, -0.62, -0.7].entries())
    things.limb(
      i === 2 ? [0.42, 0.34, 0.2] : [0.03, 0.06, 0.15],
      [[x, 1.01 + (i === 2 ? 0.1 : 0), -1.8], [x, 1.01 + (i === 2 ? 0.1 : 0), -1.5]],
      [0.06, 0.06],
      {rough: 0.7},
    );
  sculptCat(three, things, [0.98, 0.04, 0.42]);
  const props = things.build(stage, CLAY, clayLook);

  // ---------------------------------------------------------------- 两个听故事的小和尚，背对我们
  const kids = createClay(three);
  kids.turned([0.19, 0.2, 0.21], [[0, 0], [0.33, 0], [0.36, 0.06], [0.3, 0.2], [0.2, 0.36], [0.12, 0.44], [0, 0.46]], {}, 40);
  kids.ball(SKIN, [0.175, 0.17, 0.17], {at: [0, 0.6, 0]});
  for (const s of [-1, 1]) kids.ball(SKIN, [0.03, 0.05, 0.022], {at: [s * 0.175, 0.59, 0]});
  kids.limb([0.32, 0.18, 0.05], [[-0.15, 0.42, 0.06], [0.03, 0.4, -0.13], [0.24, 0.17, -0.2]], [0.03, 0.035, 0.03]);
  const novices = kids.build(stage, CLAY, {...clayLook, count: 2});

  // ---------------------------------------------------------------- 和尚
  const monk = createClay(three);
  sculptMonk(monk);
  const sitting = monk.build(stage, CLAY, clayLook);

  const face = createClay(three); // 原点在脖子
  sculptMonkHead(face);
  const head = face.build(stage, CLAY, clayLook);
  const lips = createClay(three);
  lips.ball([0.12, 0.018, 0.012], [0.055, 0.04, 0.02], {});
  const mouth = lips.build(stage, CLAY, clayLook);

  const fire = createClay(three);
  fire.turned([9, 4.2, 1.1], [[0, 0], [0.034, 0.035], [0.03, 0.09], [0.012, 0.15], [0, 0.19]], {lamp: true}, 20);
  const flame = fire.build(stage);

  const solids: Solids[] = [body, roof, ridge, props, novices, sitting, head, mouth, flame];
  return {
    solids,
    /** talk：嘴张多大，0 到 1；dusk：天多暗，灯就多亮 */
    update(t: number, talk: number, dusk: number) {
      const f = flick(t);
      lamp.uniforms.uLampColor.value.set(4.6, 2.35, 0.85).multiplyScalar(mix(0.3, 0.92, dusk) * f);
      const nod = 0.05 * Math.sin(t * 2.1) + 0.05 * talk;
      const sway = 0.07 * Math.sin(t * 1.3);
      sitting.place(0, MONK, [1, 1 + 0.008 * Math.sin(t * 2), 1]);
      const neck: V3 = [MONK[0], MONK[1] + 1.03, MONK[2] + 0.03];
      head.place(0, neck, [1, 1, 1], [nod, sway, sway * 0.5]);
      const [sy, cy, sx, cx] = [Math.sin(sway), Math.cos(sway), Math.sin(nod), Math.cos(nod)];
      const m: V3 = [0, 0.112, 0.288];
      const [y1, z1] = [m[1] * cx - m[2] * sx, m[1] * sx + m[2] * cx];
      mouth.place(0, [neck[0] + z1 * sy, neck[1] + y1, neck[2] + z1 * cy], [1, mix(0.3, 1.25, talk), 1], [nod, sway, 0]);
      for (const [i, at] of ([[-1.0, 0.17, 1.5], [1.02, 0.17, 1.42]] as V3[]).entries())
        novices.place(i, at, [1, 1, 1], [0, (i ? 0.45 : -0.45) + 0.04 * Math.sin(t * 1.1 + i * 2), 0.03 * Math.sin(t * 1.7 + i)]);
      flame.place(0, [-1.12, 1.24, 0.06], [1, 0.85 + 0.3 * f, 1], [0, 0, 0.06 * Math.sin(t * 7)]);
      for (const one of [sitting, head, mouth, novices, flame]) one.commit();
    },
  };
}
