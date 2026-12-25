/**
 * 第三个世界：星空里飘着数不清的稿纸，每一张都是一个故事。
 * 尽头一颗小星球，一盏灯，一个写字的小孩。桌上摆着和尚和机器人的玩偶：前两个故事原来是这样来的。
 */
import type * as THREE from 'three';
import {createPoints} from '../../stage/points';
import {seededRandom, type V3} from '../../stage/maths';
import {createSolids, type Solids} from '../../stage/solids';
import type {Stage} from '../../stage/types';
import {createClay, createLamp} from './clay';
import {glyphGeometry} from './page';
import {sculptCat, sculptMonk, sculptMonkHead} from './temple';
import {sculptBot, sculptBotHead} from './tower';

/** 书桌脚下那块地。小星球在它正下方，半径 GLOBE */
export const DESK: V3 = [0, -74, -48];
const GLOBE = 5.2;
export const SHEET = {at: [0, 0.835, 0.02] as V3, el: 66, size: 0.065};

const WOOD: V3 = [0.2, 0.09, 0.036];
const SKIN: V3 = [0.62, 0.36, 0.23];
const HAIR: V3 = [0.035, 0.018, 0.01];
const WOOL: V3 = [0.62, 0.55, 0.42];
const SCARF: V3 = [0.03, 0.17, 0.24];

/** 星空：深蓝打底，一条暖色的星云横过去 */
export function createSpace({three, noise, air}: Stage) {
  const uniforms = {...air.uniforms, uNoise: {value: noise}};
  const material = new three.ShaderMaterial({
    side: three.BackSide,
    depthWrite: false,
    uniforms,
    vertexShader:
      'varying vec3 vRay; void main(){ vec3 p = (modelMatrix*vec4(position, 1.)).xyz; vRay = p - cameraPosition; gl_Position = projectionMatrix*viewMatrix*vec4(p, 1.); }',
    fragmentShader: /* glsl */ `
      uniform sampler2D uNoise; uniform float uTime; varying vec3 vRay;
      vec4 at(vec3 d, float s){ vec3 w = pow(abs(d), vec3(5.)); w /= w.x + w.y + w.z; return textureLod(uNoise, d.yz*s, 0.)*w.x + textureLod(uNoise, d.zx*s + .3, 0.)*w.y + textureLod(uNoise, d.xy*s + .6, 0.)*w.z; }
      vec3 stars(vec3 d, float n, float some, float size){
        vec3 q = d*n, id = floor(q), f = fract(q) - .5; float pick = fract(sin(dot(id, vec3(127.1, 311.7, 74.7)))*43758.5453), tone = fract(pick*917.3);
        return mix(vec3(1., .78, .5), vec3(.65, .82, 1.), tone)*step(1. - some, pick)*exp(-dot(f, f)*size)*(.65 + .35*sin(uTime*(1. + 2.*tone) + pick*900.));
      }
      void main(){
        vec3 d = normalize(vRay); vec4 big = at(d, .42), mid = at(d + big.rgb*.12, 1.1), fine = at(d + mid.rgb*.05, 3.4);
        float band = dot(d, normalize(vec3(.35, .55, -.42))), river = exp(-band*band*9.);
        float cloud = smoothstep(.36, .95, big.r*.68 + mid.a*.3 + fine.a*.06)*(.16 + river);
        vec3 c = mix(vec3(.006, .010, .034), vec3(.014, .02, .062), d.y*.5 + .5);
        c += cloud*mix(vec3(.085, .035, .16), vec3(.015, .085, .14), smoothstep(.3, .7, big.g))*.8;
        c += pow(cloud, 2.4)*vec3(.55, .25, .14)*river*.75;
        c += stars(d, 70., .012, 34.)*1.7 + stars(d, 150., .016, 30.)*.9 + stars(d, 260., .02 + .03*river, 22.)*.45;
        gl_FragColor = vec4(c, 1.);
      }`,
  });
  const geometry = new three.SphereGeometry(230, 48, 32);
  const mesh = new three.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 1.5;
  air.backdrop(mesh);
  return {
    mesh,
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}

export function createStar(stage: Stage, path: V3[]) {
  const {three} = stage;
  const random = seededRandom(stage.seed + 77);
  const lamp = createLamp(stage, {
    at: [-0.36, 2.0, -0.12],
    color: [3.1, 1.75, 0.72],
    balls: [[0, 1.22, 0.66, 0.2], [0, 0.72, 0.68, 0.24], [-0.66, 0.92, -0.14, 0.1], [0.66, 0.92, -0.14, 0.09]],
  });
  const look = {declare: lamp.declare, uniforms: lamp.uniforms};
  const CLAY = 'if (glow.r < .02) { vec4 g = homeNoise(1.7); albedo *= .86 + .26*g.g; n = homeBump(n, 1.7, .008); glow = albedo*(1. - metal*.4)*lamp(vHome, nHome); }';
  const lie = (x: number, z: number) => Math.sqrt(Math.max(0, GLOBE * GLOBE - x * x - z * z)) - GLOBE;

  // ---------------------------------------------------------------- 小星球
  const land = new three.SphereGeometry(GLOBE, 160, 120);
  const globe = createSolids(stage, {
    geometry: land,
    color: [0.1, 0.2, 0.12],
    roughness: 0.95,
    ...look,
    surface: /* glsl */ `
      vec4 g = homeNoise(.16), f = homeNoise(.9); float moss = smoothstep(.34, .6, g.r + .2*(f.g - .5));
      albedo = mix(vec3(.20, .135, .10), mix(vec3(.028, .085, .045), vec3(.10, .19, .055), f.g), moss)*(.65 + .6*f.b); n = homeBump(n, .5, .16); n = homeBump(n, 2.2, .02);
      glow = albedo*lamp(vHome, nHome);`,
  });
  globe.place(0, [0, -GLOBE, 0]);
  const BLADES = 5200;
  const blades = createSolids(stage, {
    geometry: new three.ConeGeometry(0.5, 1, 4, 3).translate(0, 0.5, 0),
    count: BLADES,
    color: [0.12, 0.32, 0.04],
    roughness: 0.85,
    ...look,
    surface:
      'albedo = mix(vec3(.012, .045, .02), mix(vec3(.07, .22, .05), vec3(.26, .33, .07), vPick.x), vLocal.y); glow = albedo*lamp(vHome, vec3(0., 1., 0.))*(.3 + .9*vLocal.y);',
  });
  for (let i = 0; i < BLADES; i += 1) {
    const r = 0.5 + 3.4 * Math.sqrt(random());
    const a = random() * 6.283;
    const [x, z] = [Math.cos(a) * r, Math.sin(a) * r];
    const long = (0.05 + 0.12 * random() ** 2) * (Math.abs(x) < 0.9 && Math.abs(z) < 1 ? 0.4 : 1);
    blades.place(i, [x, lie(x, z) - 0.01, z], [0.014, long, 0.014], [z / GLOBE + (random() - 0.5) * 0.7, 0, -x / GLOBE + (random() - 0.5) * 0.7]);
  }
  const small = createClay(three);
  for (let i = 0; i < 90; i += 1) {
    // 小花
    const r = 0.95 + 2.6 * Math.sqrt(random());
    const a = random() * 6.283;
    const [x, z] = [Math.cos(a) * r, Math.sin(a) * r];
    const h = 0.12 + 0.1 * random();
    const tone: V3 = i % 3 ? [0.75, 0.7, 0.6] : [0.75, 0.42, 0.05];
    small.within({at: [x, lie(x, z), z], turn: [z / GLOBE, random() * 6, -x / GLOBE], size: 1}, () => {
      small.add(new three.CylinderGeometry(0.004, 0.005, h, 5), [0.05, 0.14, 0.03], {at: [0, h / 2, 0]});
      for (let k = 0; k < 5; k += 1)
        small.add(new three.SphereGeometry(1, 8, 6), tone, {at: [Math.cos(k * 1.257) * 0.022, h, Math.sin(k * 1.257) * 0.022], size: [0.018, 0.007, 0.018]});
      small.add(new three.SphereGeometry(1, 8, 6), [0.7, 0.35, 0.03], {at: [0, h + 0.004, 0], size: 0.011});
    });
  }
  for (let i = 0; i < 26; i += 1) {
    // 石头
    const r = 1.3 + 2.8 * random();
    const a = random() * 6.283;
    const [x, z] = [Math.cos(a) * r, Math.sin(a) * r];
    const s = 0.05 + 0.13 * random() ** 2;
    small.add(new three.IcosahedronGeometry(1, 2), [0.2, 0.19, 0.2], {at: [x, lie(x, z), z], size: [s, s * 0.65, s * 0.85], turn: [0, random() * 6, 0], rough: 0.9});
  }
  // 一棵歪脖子树，金黄的叶子
  small.limb([0.1, 0.05, 0.025], [[2.0, -0.6, -1.3], [2.05, 0.2, -1.35], [1.8, 0.9, -1.3], [1.95, 1.6, -1.35]], [0.17, 0.11, 0.09, 0.05]);
  small.limb([0.1, 0.05, 0.025], [[1.82, 0.85, -1.3], [2.2, 1.2, -1.2], [2.45, 1.45, -1.15]], [0.07, 0.05, 0.03]);
  for (let i = 0; i < 46; i += 1) {
    const [u, v] = [random() * 6.283, random() * 2 - 1];
    const c: V3 = i % 3 ? [1.9, 1.85, -1.35] : [2.5, 1.6, -1.15];
    const w = i % 3 ? 0.6 : 0.36;
    const s = 0.17 + 0.13 * random();
    small.ball([0.5 + 0.2 * random(), 0.24 + 0.1 * random(), 0.03], [s, s * 0.8, s], {
      at: [c[0] + Math.cos(u) * Math.sqrt(1 - v * v) * w, c[1] + v * w * 0.72, c[2] + Math.sin(u) * Math.sqrt(1 - v * v) * w],
      rough: 0.9,
    });
  }
  const garden = small.build(stage, CLAY, look);

  // ---------------------------------------------------------------- 书桌、灯、玩偶
  const room = createClay(three);
  room.block(WOOD, [1.8, 0.055, 0.86], {at: [0, 0.7, -0.05], rough: 0.5}, 0.02);
  for (const x of [-0.8, 0.8])
    for (const z of [-0.4, 0.3])
      room.limb(WOOD, [[x, 0.69, z], [x * 1.02, 0.35, z * 1.03], [x * 1.05, -0.12, z * 1.08]], [0.045, 0.035, 0.028], {rough: 0.5});
  room.block(
    [0.13, 0.055, 0.022],
    [15 * SHEET.size, 10 * SHEET.size, 0.03],
    {at: [0, SHEET.at[1] - 0.028, SHEET.at[2] - 0.012], turn: [(-SHEET.el * Math.PI) / 180, 0, 0], rough: 0.55},
    0.01,
  );
  room.limb(
    [0.05, 0.055, 0.06],
    [[-1.25, -0.2, -0.5], [-1.22, 0.9, -0.5], [-1.18, 1.9, -0.45], [-0.9, 2.32, -0.3], [-0.5, 2.3, -0.16], [-0.36, 2.18, -0.12]],
    [0.045, 0.032, 0.026, 0.024, 0.022, 0.022],
    {metal: true, rough: 0.4},
  );
  room.turned([0.04, 0.1, 0.1], [[0.03, 0.17], [0.07, 0.15], [0.2, 0.0], [0.21, -0.012]], {at: [-0.36, 2.03, -0.12], rough: 0.35}, 40);
  room.ball([6.5, 3.9, 1.7], 0.062, {at: [-0.36, 2.02, -0.12], lamp: true});
  // 笔筒、一摞写完的稿纸、一杯热的
  room.turned([0.1, 0.2, 0.21], [[0, 0], [0.06, 0], [0.062, 0.03], [0.058, 0.12], [0.055, 0.125], [0.05, 0.02]], {at: [0.4, 0.73, -0.36], rough: 0.3}, 28);
  for (let i = 0; i < 4; i += 1)
    room.limb(
      [[0.55, 0.3, 0.05], [0.06, 0.2, 0.2], [0.5, 0.45, 0.35], [0.15, 0.1, 0.05]][i] as V3,
      [[0.4 + 0.01 * i, 0.75, -0.36], [0.39 + 0.03 * (i - 1.5), 0.96 + 0.02 * (i % 2), -0.37 + 0.02 * (i - 1)]],
      [0.009, 0.009],
    );
  for (let i = 0; i < 9; i += 1)
    room.block(
      [0.66, 0.62, 0.54],
      [0.36, 0.008, 0.25],
      {at: [-0.33 + 0.012 * Math.sin(i * 5), 0.735 + i * 0.0095, -0.32 + 0.01 * Math.cos(i * 3)], turn: [0, 0.14 * Math.sin(i * 2.3), 0], rough: 0.95},
      0.002,
    );
  room.within({at: [-0.66, 0.728, -0.13], turn: [0, 0.55, 0], size: 0.19}, () => {
    sculptMonk(room);
    room.within({at: [0, 1.03, 0.03]}, () => sculptMonkHead(room));
  });
  room.within({at: [0.68, 0.716, -0.13], turn: [0, -0.55, 0], size: 0.185}, () => {
    sculptBot(room);
    room.within({at: [0, 1.24, -0.14]}, () => {
      sculptBotHead(room);
      for (const s of [-1, 1]) room.ball([2.2, 1.9, 1.4], [0.055, 0.085, 0.012], {at: [s * 0.15, 0.37, 0.33], lamp: true});
    });
  });
  sculptCat(three, room, [0.86, -0.06, 0.78]);
  room.turned(WOOD, [[0, 0.36], [0.2, 0.36], [0.21, 0.39], [0.19, 0.42], [0, 0.42]], {at: [0, 0, 0.74], rough: 0.5}, 32);
  for (let i = 0; i < 3; i += 1)
    room.limb(
      WOOD,
      [[0.1 * Math.cos(i * 2.09), 0.37, 0.74 + 0.1 * Math.sin(i * 2.09)], [0.19 * Math.cos(i * 2.09), -0.08, 0.74 + 0.19 * Math.sin(i * 2.09)]],
      [0.028, 0.022],
    );
  const desk = room.build(stage, CLAY, look);

  // ---------------------------------------------------------------- 写字的小孩，背对我们
  const kid = createClay(three);
  kid.turned(
    WOOL,
    [[0, 0.41], [0.2, 0.41], [0.245, 0.47], [0.235, 0.62], [0.19, 0.82], [0.12, 0.94], [0, 0.96]],
    {at: [0, 0, 0.72], turn: [-0.06, 0, 0], rough: 0.95},
    48,
  );
  for (let i = 0; i < 5; i += 1)
    kid.add(new three.TorusGeometry(0.244 - 0.012 * i - 0.0035 * i * i, 0.007, 8, 48), [0.5, 0.42, 0.3], {
      at: [0, 0.5 + i * 0.075, 0.69 - i * 0.004],
      turn: [Math.PI / 2, 0, 0],
      rough: 0.95,
    });
  for (const s of [-1, 1]) {
    kid.limb(WOOL, [[s * 0.16, 0.85, 0.66], [s * 0.32, 0.72, 0.5], [s * 0.46, 0.765, 0.24]], [0.085, 0.075, 0.065], {rough: 0.95});
    kid.ball(SKIN, [0.05, 0.04, 0.055], {at: [s * 0.485, 0.785, 0.175]});
    kid.limb([0.05, 0.075, 0.13], [[s * 0.1, 0.46, 0.66], [s * 0.13, 0.46, 0.36], [s * 0.13, 0.1, 0.3]], [0.085, 0.075, 0.06], {rough: 0.9});
    kid.ball([0.16, 0.07, 0.025], [0.065, 0.055, 0.11], {at: [s * 0.13, 0.03, 0.26], rough: 0.5});
  }
  kid.add(new three.TorusGeometry(0.125, 0.052, 18, 40), SCARF, {at: [0, 0.955, 0.685], turn: [Math.PI / 2 - 0.1, 0, 0], rough: 0.95});
  const child = kid.build(stage, CLAY, look);

  const top = createClay(three); // 头，原点在脖子
  top.ball(SKIN, [0.185, 0.19, 0.185], {at: [0, 0.18, 0]});
  for (const s of [-1, 1]) top.ball(SKIN, [0.026, 0.045, 0.035], {at: [s * 0.185, 0.165, 0.0]});
  top.ball(HAIR, [0.2, 0.185, 0.198], {at: [0, 0.225, 0.02]});
  top.ball(HAIR, [0.172, 0.13, 0.12], {at: [0, 0.125, 0.09]});
  for (let i = 0; i < 74; i += 1) {
    // 睡乱了的头发
    const a = random() * 6.283;
    const v = -0.25 + 1.2 * random();
    const d = new three.Vector3(Math.cos(a) * Math.cos(v), Math.sin(v), Math.sin(a) * Math.cos(v) + 0.15).normalize();
    if (d.z < -0.55 && d.y < 0.35) continue;
    const root: V3 = [d.x * 0.17, 0.21 + d.y * 0.155, 0.02 + d.z * 0.17];
    const long = 0.07 + 0.06 * random();
    const swirl = 0.05 * (random() - 0.3);
    top.limb(
      HAIR,
      [
        root,
        [root[0] + d.x * long * 0.6 + swirl, root[1] + d.y * long * 0.5 + 0.01, root[2] + d.z * long * 0.6],
        [root[0] + d.x * long * 0.8 + swirl * 2.4, root[1] + d.y * long * 0.45 - 0.035, root[2] + d.z * long * 0.85],
      ],
      [0.035, 0.024, 0.004],
      {rough: 0.55},
    );
  }
  const head = top.build(stage, CLAY, look);

  // 围巾的两条尾巴在飘
  const tails = createSolids(stage, {
    geometry: new three.BoxGeometry(1, 1, 1),
    count: 34,
    color: SCARF,
    roughness: 0.95,
    ...look,
    surface: 'albedo *= .8 + .5*step(.5, fract(vPick.x*3.99)); glow = albedo*lamp(vHome, nHome);',
    pick: i => [(i % 17) / 17, 0, 0, 0],
  });

  // ---------------------------------------------------------------- 飘在星空里的稿纸
  const drift: {at: V3; turn: V3; spin: V3; size: number}[] = [];
  const clear = (p: V3) =>
    Math.min(
      ...path.map((q, i) => {
        const r = path[i + 1] ?? q;
        const d: V3 = [r[0] - q[0], r[1] - q[1], r[2] - q[2]];
        const u = Math.min(1, Math.max(0, ((p[0] - q[0]) * d[0] + (p[1] - q[1]) * d[1] + (p[2] - q[2]) * d[2]) / (d[0] ** 2 + d[1] ** 2 + d[2] ** 2 || 1)));
        return Math.hypot(p[0] - q[0] - d[0] * u, p[1] - q[1] - d[1] * u, p[2] - q[2] - d[2] * u);
      }),
    );
  for (let i = 0; drift.length < 620 && i < 9000; i += 1) {
    const near = drift.length < 230;
    const u = random();
    const c = path[Math.min(path.length - 1, Math.floor(u * path.length))]!;
    const wide = near ? 16 : 75;
    const at: V3 = [c[0] + (random() - 0.5) * wide * 1.5, c[1] - (near ? 0 : 20) + (random() - 0.5) * wide, c[2] + (random() - 0.5) * wide * 1.3];
    if (at[1] > -4 || clear(at) < (near ? 1.9 : 7) || Math.hypot(at[0] - DESK[0], at[1] - DESK[1], at[2] - DESK[2]) < 11) continue;
    drift.push({
      at,
      turn: [random() * 6, random() * 6, random() * 6],
      spin: [(random() - 0.5) * 0.5, (random() - 0.5) * 0.5, (random() - 0.5) * 0.3],
      size: near ? 0.7 + 0.9 * random() : 0.9 + 1.2 * random(),
    });
  }
  const sheets = createSolids(stage, {
    geometry: new three.BoxGeometry(1, 0.64, 0.004, 14, 8, 1),
    count: drift.length,
    color: [0.8, 0.76, 0.68],
    roughness: 0.9,
    thin: true,
    surface: /* glsl */ `
      vec2 p = vLocal.xy/vec2(1., .64) + .5; vec2 q = vec2(p.x*15. - 2., p.y*9. - 1.5); float line = floor(q.y), keep = fadeDetail(q);
      float on = step(0., q.x)*step(q.x, 11. - 7.*step(line, .5)*vPick.y)*step(0., line)*step(line, 5.);
      float ink = step(.3, fract(sin(dot(floor(q*vec2(3., 3.)), vec2(12.9, 78.2)) + vPick.x*70.)*437.))*step(.18, fract(q.x))*step(.3, fract(q.y));
      albedo = mix(albedo, vec3(.06, .05, .05), mix(.32, ink, keep)*on); albedo *= .55; glow = albedo*vec3(.62, .46, .30)*(.35 + .9*vPick.z);`,
  });

  // 远处带环的大星球
  const giant = createSolids(stage, {
    geometry: new three.SphereGeometry(1, 96, 64),
    color: [0.5, 0.3, 0.3],
    roughness: 1,
    surface:
      'float v = vLocal.y + .03*(homeNoise(.02).g - .5); vec4 g = noiseOn(vec3(v*1.3, .3, .1), vec3(0., 1., 0.)), f = noiseOn(vec3(v*5., .7, .2), vec3(0., 1., 0.)); albedo = mix(vec3(.62, .36, .25), vec3(.12, .28, .36), smoothstep(.3, .7, g.r)); albedo = mix(albedo, vec3(.78, .66, .52), .5*smoothstep(.5, .8, f.g)); glow = albedo*.02;',
  });
  giant.place(0, [-62, -104, -190], [30, 30, 30], [0.2, 0, 0.36]);
  const band = createSolids(stage, {
    geometry: new three.RingGeometry(1.35, 2.25, 180, 1),
    color: [0.6, 0.5, 0.4],
    roughness: 1,
    thin: true,
    surface:
      'float r = length(vLocal.xy); vec4 g = noiseOn(vec3(r*1.7, .2, .1), vec3(0., 1., 0.)), f = noiseOn(vec3(r*9., .5, .1), vec3(0., 1., 0.)); if (g.g*.7 + f.b*.4 < .42) discard; albedo = mix(vec3(.5, .4, .32), vec3(.2, .3, .36), g.r); glow = albedo*.16;',
  });
  band.place(0, [-62, -104, -190], [30, 30, 30], [Math.PI / 2 + 0.34, 0.3, 0]);

  // ---------------------------------------------------------------- 「星」字：立起来发光，散成金粉，绕成小星球的光环
  const shape = glyphGeometry(three, '星', 0.06, 0.004, 8);
  const word = createSolids(stage, {
    geometry: shape,
    color: [0.02, 0.02, 0.02],
    uniforms: {uTurn: {value: 0}, uGone: {value: 0}},
    declare: 'uniform float uTurn; uniform float uGone;',
    surface:
      'vec4 g = noiseOn(vLocal*.9, vec3(0., 0., 1.)); if (g.g*.6 + g.b*.4 < uGone*1.1 - .05) discard; albedo = vec3(0.); metal = 1.; rough = 1.; glow = mix(vec3(.022, .019, .018), vec3(3.2, 1.75, .55), uTurn);',
  });
  const flatShape = shape.getAttribute('position');
  const POINTS = 5200;
  const from: V3 = [2, 0.35, 0];
  const dust = createPoints(stage, {
    count: POINTS,
    color: [0.62, 0.32, 0.1],
    size: 0.04,
    drift: 2.2,
    stagger: 0.8,
    place(_, rand) {
      const k = Math.floor((rand() * flatShape.count) / 3) * 3; // 在字的面上随便挑一个三角形
      const [a, b] = [Math.sqrt(rand()), rand()];
      const at = (axis: 'getX' | 'getY') => flatShape[axis](k) * (1 - a) + flatShape[axis](k + 1) * a * (1 - b) + flatShape[axis](k + 2) * a * b;
      const angle = rand() * 6.283;
      const r = 7.6 + 2.6 * rand() ** 1.6;
      const [x, z] = [Math.cos(angle) * r, Math.sin(angle) * r];
      return {from: [from[0] + at('getX'), from[1], from[2] - at('getY')], to: [DESK[0] + x, DESK[1] - GLOBE + x * 0.32 + (rand() - 0.5) * 0.12, DESK[2] + z]};
    },
  });

  const local: Solids[] = [globe, blades, garden, desk, child, head, tails];
  const far: Solids[] = [sheets, giant, band, word];
  return {
    local,
    far,
    dust,
    hero: word,
    casters: [globe, garden, desk, child, head, sheets],
    update(t: number, input: {turn: number; gone: number; rise: number; travel: number; alpha: number; height: number; scale: number; nod: number}) {
      word.uniforms.uTurn!.value = input.turn;
      word.uniforms.uGone!.value = input.gone;
      word.place(0, [2, 0.01 + 0.35 * input.rise, 0], [1, 1, 1], [-Math.PI / 2, 0, 0]);
      word.commit();
      word.mesh.visible = input.gone < 1;
      dust.update({travel: input.travel, alpha: input.alpha, height: input.height});
      ((dust.points as THREE.Points).material as THREE.ShaderMaterial).uniforms.uSize!.value = 0.04 * input.scale;
      drift.forEach((one, i) =>
        sheets.place(
          i,
          [one.at[0], one.at[1] + 0.25 * Math.sin(t * 0.7 + i), one.at[2]],
          [one.size, one.size, one.size],
          [one.turn[0] + one.spin[0] * t, one.turn[1] + one.spin[1] * t, one.turn[2] + one.spin[2] * t],
        ),
      );
      sheets.commit();
      head.place(0, [0, 0.965, 0.7], [1, 1, 1], [-0.32 + 0.05 * input.nod * Math.sin(t * 3.1), 0.1 * Math.sin(t * 0.9), 0.05 * Math.sin(t * 1.3)]);
      head.commit();
      for (let i = 0; i < 34; i += 1) {
        const [k, s] = [i % 17, i < 17 ? 0 : 1];
        const u = k / 16;
        const swing = u * (0.09 * Math.sin(t * 2.2 - k * 0.42 + s) + 0.05 * Math.sin(t * 3.7 - k * 0.6));
        tails.place(
          i,
          [0.06 + 0.055 * s + 0.62 * u, 0.94 - 0.16 * u * u + swing + 0.03 * s, 0.82 + 0.16 * u + 0.05 * s + swing * 0.6],
          [0.05, 0.016, 0.085],
          [0.5, 0, 1.0 * Math.cos(t * 2.2 - k * 0.42 + s) * 0.35 * u - 0.3 * u],
        );
      }
      tails.commit();
    },
    dispose() {
      dust.dispose();
      for (const one of [...local, ...far]) one.dispose();
    },
  };
}
