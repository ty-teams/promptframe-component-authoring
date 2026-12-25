/** 街尽头的钟楼：露台上坐着个白铁皮机器人，背后是亮着的钟面，手里举着一块屏。原点在露台地面正中，朝 +z。 */
import type {V3} from '../../stage/maths';
import {createSolids, type Solids} from '../../stage/solids';
import type {Stage} from '../../stage/types';
import {createClay, createLamp, type Clay} from './clay';

const ENAMEL: V3 = [0.72, 0.7, 0.64];
const BRASS: V3 = [0.85, 0.52, 0.2];
const STEEL: V3 = [0.32, 0.34, 0.37];
const DARK: V3 = [0.015, 0.017, 0.022];
const STONE: V3 = [0.12, 0.115, 0.125];
export const SCREEN = {at: [0, 1.0, 0.62] as V3, el: 12, size: 1.05 / 14};

/** 坐着的机器人，不带头 */
export function sculptBot(c: Clay) {
  c.block([0.2, 0.1, 0.045], [1.15, 0.36, 0.62], {at: [0, 0.23, -0.2], rough: 0.6}, 0.05); // 坐着的木箱
  c.block(ENAMEL, [0.78, 0.7, 0.54], {at: [0, 0.8, -0.16], rough: 0.32}, 0.17);
  c.block(STEEL, [0.6, 0.12, 0.44], {at: [0, 0.44, -0.12], metal: true, rough: 0.35}, 0.05);
  c.turned(BRASS, [[0, 0], [0.11, 0], [0.12, 0.02], [0.09, 0.035], [0, 0.03]], {at: [-0.2, 0.98, 0.1], turn: [Math.PI / 2, 0, 0], metal: true, rough: 0.25}, 24);
  c.turned(STEEL, [[0.11, 0], [0.1, 0.03], [0.12, 0.05], [0.1, 0.08], [0.12, 0.1], [0.1, 0.13]], {at: [0, 1.13, -0.16], metal: true, rough: 0.35}, 24);
  for (const s of [-1, 1]) {
    c.ball(BRASS, 0.12, {at: [s * 0.45, 1.03, -0.14], metal: true, rough: 0.28});
    c.limb(STEEL, [[s * 0.47, 1.0, -0.12], [s * 0.66, 0.76, 0.1], [s * 0.64, 0.8, 0.42]], [0.06, 0.055, 0.055], {metal: true, rough: 0.35});
    c.ball(BRASS, 0.085, {at: [s * 0.665, 0.76, 0.12], metal: true, rough: 0.28});
    c.block(ENAMEL, [0.17, 0.2, 0.26], {at: [s * 0.62, 0.82, 0.54], rough: 0.32}, 0.06);
    for (let k = 0; k < 3; k += 1)
      c.limb(
        ENAMEL,
        [[s * 0.6, 0.89 - k * 0.075, 0.63], [s * 0.585, 0.89 - k * 0.075, 0.72], [s * 0.545, 0.885 - k * 0.075, 0.735]],
        [0.032, 0.03, 0.026],
        {rough: 0.32},
      );
    c.limb(STEEL, [[s * 0.24, 0.42, 0.0], [s * 0.28, 0.44, 0.38], [s * 0.28, 0.12, 0.52]], [0.075, 0.07, 0.06], {metal: true, rough: 0.35});
    c.ball(BRASS, 0.095, {at: [s * 0.28, 0.42, 0.4], metal: true, rough: 0.28});
    c.block(ENAMEL, [0.25, 0.16, 0.4], {at: [s * 0.28, 0.12, 0.6], rough: 0.32}, 0.07);
  }
}
/** 机器人的头，原点在脖子 */
export function sculptBotHead(c: Clay) {
  c.block(ENAMEL, [0.86, 0.62, 0.6], {at: [0, 0.33, 0], rough: 0.3}, 0.2);
  c.block(DARK, [0.68, 0.42, 0.1], {at: [0, 0.33, 0.275], rough: 0.14}, 0.045);
  for (const s of [-1, 1]) {
    c.turned(
      BRASS,
      [[0, 0], [0.12, 0], [0.12, 0.05], [0.07, 0.08], [0, 0.085]],
      {at: [s * 0.42, 0.33, 0], turn: [0, 0, (-s * Math.PI) / 2], metal: true, rough: 0.28},
      28,
    );
    c.ball([0.7, 0.28, 0.12], [0.05, 0.03, 0.01], {at: [s * 0.235, 0.235, 0.326]});
  }
  c.limb(STEEL, [[0, 0.62, 0], [0.01, 0.78, 0], [0.05, 0.92, 0]], [0.018, 0.014, 0.012], {metal: true, rough: 0.35});
  c.ball([2.4, 1.3, 0.4], 0.055, {at: [0.055, 0.95, 0], lamp: true});
}

export function createTower(stage: Stage, drop: number) {
  const {three} = stage;
  const lamp = createLamp(stage, {at: [0.1, 1.25, 1.55], color: [1.15, 1.2, 1.3], balls: [[9, 9, 9, 0.1]]});
  const look = {declare: lamp.declare, uniforms: lamp.uniforms};
  const PAINT =
    'if (glow.r < .02) { vec4 g = homeNoise(.9); albedo *= .88 + .2*g.g; glow = albedo*(1. - metal*.5)*lamp(vHome, nHome) + albedo*vec3(.30, .16, .06)*max(dot(nHome, normalize(vec3(0., .35, -1.))), 0.); }';

  const stone = createClay(three);
  // 楼身：一层层往里收
  const tiers: [number, number, number][] = [[7.4, -drop, 12], [6.6, -drop + 12, 8], [5.8, -drop + 20, drop - 20]];
  for (const [w, y, h] of tiers) {
    stone.block(STONE, [w, h, w], {at: [0, y + h / 2, -0.6]}, 0.06);
    stone.block([0.2, 0.18, 0.16], [w + 0.3, 0.22, w + 0.3], {at: [0, y + h - 0.11, -0.6]}, 0.05);
  }
  stone.block([0.16, 0.15, 0.15], [5.8, 0.1, 5.8], {at: [0, 0.0, -0.6]}, 0.02);
  // 栏杆留个口子，镜头从正面进来
  for (const x of [-2.8, 2.8])
    for (let i = 0; i < 9; i += 1)
      stone.turned([0.24, 0.23, 0.22], [[0.07, 0], [0.09, 0.05], [0.045, 0.16], [0.075, 0.34], [0.05, 0.46], [0.08, 0.5]], {at: [x, 0.05, 2.1 - i * 0.55]}, 14);
  for (const x of [-2.8, 2.8]) stone.block([0.24, 0.23, 0.22], [0.24, 0.1, 5], {at: [x, 0.6, -0.1]}, 0.03);
  for (const s of [-1, 1]) {
    for (let i = 0; i < 3; i += 1)
      stone.turned([0.24, 0.23, 0.22], [[0.07, 0], [0.09, 0.05], [0.045, 0.16], [0.075, 0.34], [0.05, 0.46], [0.08, 0.5]], {at: [s * (2.7 - i * 0.42), 0.05, 2.25]}, 14);
    stone.block([0.24, 0.23, 0.22], [1.25, 0.1, 0.24], {at: [s * 2.3, 0.6, 2.25]}, 0.03);
    stone.ball(BRASS, 0.13, {at: [s * 1.72, 0.76, 2.25], metal: true, rough: 0.25});
  }
  // 钟楼的上半截
  stone.block(STONE, [4.6, 5.2, 1.9], {at: [0, 2.6, -2.55]}, 0.06);
  for (const s of [-1, 1]) stone.block([0.19, 0.175, 0.17], [0.5, 5.5, 2.1], {at: [s * 2.25, 2.75, -2.5]}, 0.05);
  stone.block([0.22, 0.2, 0.18], [5.2, 0.32, 2.4], {at: [0, 5.3, -2.5]}, 0.05);
  stone.add(new three.ConeGeometry(3.0, 3.6, 4, 1).rotateY(Math.PI / 4).scale(1, 1, 0.55), [0.03, 0.075, 0.075], {at: [0, 7.2, -2.5], rough: 0.4});
  stone.limb(BRASS, [[0, 8.8, -2.5], [0, 9.6, -2.5], [0, 10.6, -2.5]], [0.05, 0.03, 0.008], {metal: true, rough: 0.3});
  const ring = new three.TorusGeometry(1.86, 0.12, 20, 96);
  stone.add(ring, BRASS, {at: [0, 2.75, -1.56], metal: true, rough: 0.28});
  const body = stone.build(
    stage,
    `if (abs(nHome.z) > .5 && vHome.y < -1. && abs(vHome.x) < 2.8) { vec2 q = vec2(vHome.x/.7, vHome.y/1.1); float w = stripe(q.x + .3, .6)*stripe(q.y, .74)*step(.35, fract(sin(dot(floor(vec2(q.x + .3, q.y)), vec2(12.9, 78.2)))*437.5)); glow = mix(vec3(.3, .15, .055), vec3(1.7, .85, .3)*w, fadeDetail(q)); albedo *= 1. - .8*w; } else { ${PAINT} }`,
    look,
  );

  const dial = createSolids(stage, {
    geometry: new three.CircleGeometry(1.8, 96),
    color: [0.8, 0.7, 0.5],
    uniforms: {uTell: {value: 0}},
    declare: 'uniform float uTell;',
    surface: /* glsl */ `
      vec2 p = vLocal.xy; float r = length(p), a = atan(p.x, p.y)/6.28318*12., px = fwidth(r)*1.2;
      float near = abs(a - floor(a + .5))*r*.5236, bold = step(abs(mod(floor(a + .5) + .5, 3.) - .5), .1);
      float marks = (1. - smoothstep(.05 + .04*bold - px, .05 + .04*bold + px, near))*smoothstep(1.18 - px, 1.18 + px, r)*(1. - smoothstep(1.56 - px, 1.56 + px, r));
      float lines = (1. - smoothstep(.012, .012 + px*2., abs(r - 1.66))) + (1. - smoothstep(.008, .008 + px*2., abs(r - 1.08)));
      vec2 d1 = vec2(sin(uTell), cos(uTell)), d2 = vec2(sin(uTell/12. + 5.2), cos(uTell/12. + 5.2));
      float h1 = length(p - d1*clamp(dot(p, d1), -.25, 1.42)) - .035, h2 = length(p - d2*clamp(dot(p, d2), -.2, .95)) - .055;
      float dark = clamp(marks + lines + 1. - smoothstep(-px, px, min(min(h1, h2), r - .1)), 0., 1.);
      albedo = vec3(0.); metal = 1.; rough = 1.;
      glow = mix(vec3(1.75, 1.08, .46)*(1.12 - .38*r*r/3.2)*(.9 + .2*homeNoise(.5).g), vec3(.035, .018, .01), dark);`,
  });
  dial.place(0, [0, 2.75, -1.59]);

  // ---------------------------------------------------------------- 机器人
  const bot = createClay(three);
  sculptBot(bot);
  const torso = bot.build(stage, PAINT, look);

  const skull = createClay(three); // 原点在脖子
  sculptBotHead(skull);
  const head = skull.build(stage, PAINT, look);
  const light = createClay(three);
  light.ball([2.6, 2.3, 1.7], [0.055, 0.085, 0.012], {lamp: true});
  const eyes = light.build(stage, '', {count: 2});
  const bars = createClay(three);
  bars.block([2.6, 2.3, 1.7], [0.022, 0.1, 0.01], {lamp: true}, 0.004);
  const mouth = bars.build(stage, '', {count: 7});

  // 两个来听故事的小家伙，背对我们
  const pal = createClay(three);
  pal.ball(ENAMEL, [0.27, 0.25, 0.26], {at: [0, 0.3, 0], rough: 0.32});
  pal.block(STEEL, [0.34, 0.1, 0.3], {at: [0, 0.07, 0], metal: true, rough: 0.35}, 0.04);
  pal.limb(STEEL, [[0, 0.53, 0], [0, 0.63, 0], [0.02, 0.72, 0]], [0.012, 0.01, 0.01], {metal: true, rough: 0.35});
  pal.ball([2.2, 1.2, 0.36], 0.036, {at: [0.02, 0.74, 0], lamp: true});
  for (const s of [-1, 1]) pal.ball(BRASS, [0.05, 0.075, 0.075], {at: [s * 0.265, 0.3, 0], metal: true, rough: 0.28});
  const pals = pal.build(stage, PAINT, {...look, count: 2});

  // 屏幕的边框
  const frame = createClay(three);
  const s = SCREEN.size;
  frame.block(DARK, [14.9 * s, 9.9 * s, 0.05], {at: [0, 0, -0.035], rough: 0.2}, 0.02);
  const bezel = frame.build(stage);
  bezel.place(0, SCREEN.at, [1, 1, 1], [(-SCREEN.el * Math.PI) / 180, 0, 0]);

  const solids: Solids[] = [body, dial, torso, head, pals, bezel, eyes, mouth];
  return {
    solids,
    casters: [body, torso, head, pals],
    update(t: number, talk: number) {
      dial.uniforms.uTell!.value = t * 0.6;
      const [nod, turn] = [0.05 * Math.sin(t * 2.3) + 0.04 * talk, 0.13 * Math.sin(t * 1.1)];
      const neck: V3 = [0, 1.24, -0.14];
      head.place(0, neck, [1, 1, 1], [nod, turn, 0.05 * Math.sin(t * 1.7)]);
      const on = (x: number, y: number, z: number): V3 => {
        const [cx, sx, cy, sy] = [Math.cos(nod), Math.sin(nod), Math.cos(turn), Math.sin(turn)];
        const [y1, z1] = [y * cx - z * sx, y * sx + z * cx];
        return [neck[0] + x * cy + z1 * sy, neck[1] + y1, neck[2] - x * sy + z1 * cy];
      };
      const blink = t % 2.7 < 0.12 ? 0.12 : 1;
      eyes.place(0, on(-0.15, 0.37, 0.33), [1, blink, 1], [nod, turn, 0]);
      eyes.place(1, on(0.15, 0.37, 0.33), [1, blink, 1], [nod, turn, 0]);
      for (let i = 0; i < 7; i += 1) mouth.place(i, on((i - 3) * 0.034, 0.215, 0.328), [1, 0.16 + 0.95 * talk * Math.abs(Math.sin(t * 19 + i * 1.7)), 1], [nod, turn, 0]);
      pals.place(0, [-1.05, 0.05, 1.45], [1, 1, 1], [0.02 * Math.sin(t * 2), -0.5, 0.05 * Math.sin(t * 1.9)]);
      pals.place(1, [1.1, 0.05 + 0.03 * Math.abs(Math.sin(t * 3)), 1.3], [0.9, 0.9, 0.9], [0, 0.55, 0.05 * Math.sin(t * 1.5 + 1)]);
      for (const one of [head, eyes, mouth, pals]) one.commit();
    },
  };
}
