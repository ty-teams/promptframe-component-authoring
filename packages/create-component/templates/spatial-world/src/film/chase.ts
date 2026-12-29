/**
 * 第一幕，追：午后的桌上，一颗玻璃弹珠沿着木轨一路滚下来，镜头贴在它侧后方。滚进木碗，停住，才看清里面有丝带。
 * 拍法是跟拍：它在画面里几乎不动，飞过去的是积木、拱门和铅笔。单位是厘米。
 */
import {studio} from '../stage/cinema';
import {createFloor} from '../stage/floor';
import {ease, hex, mix, seededRandom, type V3} from '../stage/maths';
import type {Gate, Scene} from '../stage/scenes';
import {createSky} from '../stage/sky';
import {createShadow, createSolids} from '../stage/solids';
import {createRig, follow, sunAt, type Timeline} from '../stage/timeline';
import type {CameraKey, Light, Sound, Stage} from '../stage/types';
import {createWorkshop, skins} from '../stage/workshop';
import {COLORS} from './ribbons';

const RADIUS = 0.9, LONG = 118, BOWL: V3 = [-9.6, 0, -130], RING = 6.2;

/** 木轨：往前 d 厘米时在哪。左右摆两下，中间拱起来一次 */
const track = (d: number): V3 => [5.5 * Math.sin(d * 0.052) - 3.4 * ease(70, LONG, d), 33 - 26.4 * (d / LONG) ** 1.15 + 1.5 * Math.sin(d * 0.105), -d];
/** 起步就在滚，越滚越快 */
const rolled = (s: number) => 16 * s + 7.2 * s * s;
const LEAVES = (Math.sqrt(16 ** 2 + 4 * 7.2 * LONG) - 16) / 14.4;   // 第几秒离开木轨
/** 木轨是一截一截接起来的，滚过一道缝就嗒嗒两下，越滚越密 */
const seams = Array.from({length: 15}, (_, i) => (Math.sqrt(16 ** 2 + 4 * 7.2 * (5 + i * 7.25)) - 16) / 14.4).flatMap((s, i): Sound['hits'] => [
  {kind: 'tile', at: ['run', 0, s], gain: 0.2 + 0.012 * i, size: 0.04}, {kind: 'tile', at: ['run', 0, s + 0.05 - 0.0015 * i], gain: 0.11 + 0.008 * i, size: 0.03}]);
const dish = (r: number) => 0.7 + r * r * 0.05;
/** 弹珠：离开轨道以后顺着碗边转进去，越转越小，停在碗底 */
export function marbleAt(s: number): V3 {
  if (s <= LEAVES) { const [x, y, z] = track(rolled(s)); return [x, y + RADIUS, z]; }
  const u = s - LEAVES, end = track(LONG), left = Math.exp(-Math.max(0, u - 0.1) * 2.6) * (1 - ease(1, 2.1, u)), turn = -5.2 * (1 - Math.exp(-u * 1.5)) / 1.5 * 1.3;
  const r = RING * left, spot: V3 = [BOWL[0] + r * Math.cos(turn), dish(r) + RADIUS, BOWL[2] + r * Math.sin(turn)], into = ease(0, 0.24, u);
  const free: V3 = [end[0], end[1] + RADIUS - 60 * u * u, end[2] - 34 * u];
  return [mix(free[0], spot[0], into), mix(free[1], spot[1], into), mix(free[2], spot[2], into)];
}

const camera: CameraKey[] = [   // 相对弹珠写，所以它在画面里几乎不动
  {beat: 'run', at: 0, eye: [-3.4, 2.2, 7.8], look: [0.9, 0.1, -3], fov: 40},
  {beat: 'run', at: 0.42, eye: [3.4, 1.7, 7], look: [-0.7, 0.4, -4], fov: 44},
  {beat: 'run', at: 0.8, eye: [4.6, 4.6, 8.4], look: [-0.6, -0.4, -3.2], fov: 42},
  {beat: 'rest', at: 0.15, eye: [2.6, 7.6, 7.4], look: [0, 0.1, 0], fov: 30, hold: 5},
];
/** 从碗上方往弹珠里看。门就是朝着镜头的那片玻璃，门里是下一幕 */
export const marble = (t: number): Gate => {
  const [x, y, z] = marbleAt(t), face: V3 = [0.238, 0.695, 0.678];
  return {at: [x + face[0] * RADIUS, y + face[1] * RADIUS, z + face[2] * RADIUS], face, wide: 1.04, high: 1.04, round: true, soft: 0.3, melt: [0.2, 0.55], to: {at: [0, 0, 26], face: [0, 0, 1], high: 12.2}};
};

const light: Light = {sun: sunAt(27, -118), sunColor: [3.9, 2.75, 1.65], zenith: [0.05, 0.056, 0.07], horizon: [0.26, 0.2, 0.15], glow: [0.8, 0.5, 0.25], fog: 0};

/** 弹珠：光进玻璃先折一下，再往里一步步走，碰到拧着的三片丝带就上色 */
function createMarble(stage: Stage) {
  const {three} = stage, home = {value: new three.Matrix3()}, spin = new three.Quaternion(), roll = new three.Quaternion(), turn = new three.Matrix4();
  const ball = createSolids(stage, {
    geometry: new three.SphereGeometry(RADIUS, 96, 64), color: [0.01, 0.012, 0.014], roughness: 0.06, uniforms: {uHome: home, uTints: {value: COLORS.map(color => new three.Vector3(...color))}},
    declare: 'uniform mat3 uHome; uniform vec3 uTints[3];',
    surface: /* glsl */ `
      vec3 look = normalize(vWorld - cameraPosition), way = uHome*refract(look, n, .66), p = uHome*n, out_ = vec3(0.);
      float along = -2.*dot(p, way), step_ = along/40., seen = 1.;
      p += way*step_*fract(52.98*fract(dot(gl_FragCoord.xy, vec2(.0671, .00584))));
      for (int i = 0; i < 40; i++) {
        p += way*step_;
        float d = length(p.xy), a = (atan(p.y, p.x) + p.z*2.1)/6.2832*3. + 9.; int k = int(mod(floor(a + .5), 3.));
        float off = abs(fract(a + .5) - .5)*2.09*d, sheet = smoothstep(.03, .01, off)*smoothstep(.64, .56, d)*smoothstep(.9, .78, length(p));
        float cover = (1. - exp(-sheet*step_*(9. + 26.*smoothstep(.35, .75, sin(d*17. + p.z*7.)*.5 + .5))))*seen;
        out_ += cover*uTints[k]*(uHorizon*2. + uSunColor*.42*(.55 + .45*dot(normalize(p + 1e-4), uHome*uSun)))*(.7 + .6*smoothstep(.2, .7, d)); seen -= cover;
      }
      vec3 leave = normalize(p)*uHome;                                       // 玻璃把背后的房间倒过来
      vec3 room = mix(vec3(.30, .16, .07)*1.3, skyColor(vec3(leave.x, abs(leave.y), leave.z))*1.25, smoothstep(.25, -.35, leave.y));
      glow += out_ + room*seen*(1. - .75*smoothstep(.55, 1., 1. - max(dot(-look, n), 0.)));
      glow += uSunColor*(.8*pow(max(dot(leave, -uSun), 0.), 22.) + 3.*pow(max(dot(reflect(look, n), uSun), 0.), 900.));`,
  });
  return {
    ...ball,
    /** 滚了多远就转多少，停下时丝带的轴正对着镜头 */
    pose(s: number) {
      const at = marbleAt(s), far = rolled(Math.min(s, LEAVES)) + 16 * (1 - Math.exp(-Math.max(0, s - LEAVES) * 2)), still = ease(LEAVES + 0.3, LEAVES + 1.5, s);
      roll.setFromEuler(new three.Euler(-far / RADIUS, 0.3, 0.2));
      spin.setFromUnitVectors(new three.Vector3(0, 0, 1), new three.Vector3(0.238, 0.695, 0.678).normalize());
      roll.slerp(spin, still);
      ball.mesh.position.set(...at);
      ball.mesh.quaternion.copy(roll);
      ball.mesh.updateMatrixWorld();
      home.value.setFromMatrix4(turn.makeRotationFromQuaternion(roll).transpose());
      return at;
    },
  };
}

function build(stage: Stage) {
  const {three} = stage, random = seededRandom(stage.seed + 7), sky = createSky(three, stage.noise, stage.air), ball = createMarble(stage);
  const table = createFloor(stage, {
    color: hex('#8a5a34'), wet: 0.32, rough: 0.55,
    surface: /* glsl */ `
      float plank = floor(p.x/13.), grainy = texture2D(uNoise, vec2(p.x*.09 + plank*.37, p.y*.006)).g, vein = texture2D(uNoise, vec2(p.x*.55 + plank*.7, p.y*.018)).b;
      albedo *= (.62 + .3*dice(vec2(plank, 3.)).x)*(.65 + .5*grainy)*(.82 + .3*vein); rough += .3*vein;
      albedo *= 1. - .75*stripe(p.x/13. + .006, .012);`,
  });
  // 木轨两根，每隔一段一根木柱托着
  const rail = createWorkshop(stage, {size: 8}), rod = skins.wood(hex('#8a5426')), beech = skins.wood(hex('#c89a62'));
  for (const side of [-0.62, 0.62]) rail.tube(Array.from({length: 60}, (_, i): V3 => { const [x, y, z] = track((i / 59) * (LONG + 1)); return [x + side, y + 0.14, z]; }), 0.14, rod);
  for (let d = 3; d < LONG; d += 14.5) {
    const [x, y, z] = track(d);
    rail.box([1.9, 0.5, 0.8], beech, {at: [x, y - 0.3, z], round: 0.1});
    rail.turned([[0.42, 0], [0.42, y - 0.5]], beech, {at: [x, 0, z]});
    rail.turned([[1.6, 0], [1.6, 0.5], [0.6, 0.9]], beech, {at: [x, 0, z]});
  }
  const run = rail.build({wear: 0.2, grime: 0.15, dust: 0}), lathe = createWorkshop(stage, {size: 2.2}), inner = Array.from({length: 14}, (_, i): [number, number] => [(i / 13) * 8.6, dish((i / 13) * 8.6)]);
  lathe.turned([[0, 0], [3.4, 0], [6.2, 1.4], [9.2, dish(8.6)], ...inner.reverse()], skins.plain(hex('#8a5230'), 0.42), {at: BOWL});
  const bowl = lathe.build({wear: 0.1, grime: 0.05, dust: 0, surface: /* glsl */ `   // 木纹顺着一个方向走，中间鼓成一个个尖拱
    float bend = vWorld.x + 3.*texture2D(uNoise, vWorld.xz*vec2(.02, .008)).r, ring = texture2D(uNoise, vec2(bend*.09, vWorld.z*.003)).g, pore = texture2D(uNoise, vec2(bend*.8, vWorld.z*.03)).b;
    albedo *= mix(.55, 1.25, ring)*(.78 + .4*pore); rough += .25*pore - .1;`});

  // 积木：贴着轨道两边站，近的从镜头边上擦过去；轨道从两座拱门里穿过
  const blocks = createWorkshop(stage, {size: 6}), paints = ['#c8452f', '#e2a63a', '#f0e4cc', '#2f5b7c', '#d8bd93', '#6f8f5a'].map(color => skins.plain(hex(color), 0.55));
  const paint = () => paints[Math.floor(random() * paints.length)]!;
  for (const d of [30, 66]) {
    const [x, y, z] = track(d), top = y + 7;
    for (const side of [-1, 1]) for (let h = 0; h < top; h += 6) blocks.box([4, Math.min(6, top - h) - 0.05, 4], paint(), {at: [x + side * 5.6, h + Math.min(6, top - h) / 2, z], turn: [0, (random() - 0.5) * 0.16, 0], round: 0.3});
    blocks.box([16.4, 3.4, 4.2], paint(), {at: [x, top + 1.7, z], round: 0.3});
    blocks.turned([[0, 4.6], [2.3, 0]].reverse() as [number, number][], paint(), {at: [x + 4, top + 3.4, z]});
  }
  for (let d = -6; d < LONG + 40; d += 5.2) for (const side of [-1, 1]) {
    const [x, y] = track(Math.min(d, LONG)), near = 6.5 + random() * random() * 26, tall = Math.max(4, (y + 5) * (0.35 + 0.8 * random()) * (near > 14 ? 1.25 : 1)), wide = 3.4 + random() * 2.6;
    if (random() < 0.16) continue;
    for (let h = 0; h < tall; h += wide) blocks.box([wide, wide - 0.06, wide], paint(), {at: [x + side * near + (random() - 0.5) * 0.5, h + wide / 2, -d + random() * 3], turn: [0, (random() - 0.5) * 0.5, 0], round: 0.28});
  }
  for (const [at, turn, color] of [[[16, 0.45, -128], 0.9, '#d9472b'], [[-24, 0.45, -118], -0.5, '#e2a63a'], [[6, 0.45, -141], 0.35, '#2f5b7c']] as [V3, number, string][]) blocks.within({at, turn: [0, turn, 0]}, () => {
    blocks.turned([[0.42, 0], [0.42, 15]], skins.plain(hex(color), 0.4), {up: [1, 0, 0]});
    blocks.turned([[0.42, 15], [0.09, 17]], skins.plain(hex('#e8c79a'), 0.8), {up: [1, 0, 0]});
  });
  blocks.box([700, 260, 4], skins.plain(hex('#c79f78'), 0.95), {at: [0, 100, -270]});                // 远处的墙和一排书，虚着
  for (let i = 0; i < 46; i += 1) blocks.box([5 + random() * 4, 26 + random() * 14, 18], paint(), {at: [-190 + i * 8.6, 58, -258]});
  blocks.box([420, 4, 24], skins.wood(hex('#5b3520')), {at: [0, 40, -258]});
  const toys = blocks.build({wear: 0.12, grime: 0.05, dust: 0.05});
  // 画外的窗格子，只为了在桌上投下一道道光
  const panes = createSolids(stage, {geometry: new three.BoxGeometry(1, 1, 1), color: [0.1, 0.1, 0.1], count: 14});
  for (let i = 0; i < 14; i += 1) panes.place(i, i < 12 ? [-95, 45, 46 - i * 21] : [-95, 30 + (i - 12) * 32, -60], i < 12 ? [2, 130, 4.5] : [2, 4, 300]);
  panes.commit();

  const shadow = createShadow(stage, [run, bowl, toys, ball, panes], {center: [0, 10, 0], reach: 34, size: 2048, soft: 0.035});
  shadow.cover(table, run, bowl, toys, ball);
  return {
    objects: [shadow.mesh, sky.mesh, table.mesh, run.mesh, bowl.mesh, toys.mesh, ball.mesh], resize: table.setSize,
    update(_: unknown, t: number) { const [x, y, z] = ball.pose(t); shadow.refresh([x, y * 0.5, z - 8]); },
    dispose() { for (const part of [sky, table, run, bowl, toys, panes, ball, shadow]) part.dispose(); },
  };
}

export const chase: Scene = {
  beats: [{id: 'run', seconds: Number(LEAVES.toFixed(2)), label: '跟着弹珠一路滚下来'}, {id: 'rest', seconds: 3.1, label: '停在碗里，看清里面的丝带'}],
  sound: {
    layers: [
      {kind: 'roll', from: ['run', 0, -0.8], to: ['rest', 0.1], gain: [0.35, 0.8]},
      {kind: 'roll', from: ['rest', 0.03], to: ['rest', 0.95], gain: [0.75, 0.2]},        // 在碗里转圈，越转越慢
      {kind: 'breeze', from: ['rest', 0.02], to: ['rest', 1, 0.8], gain: [0.12, 0.7], follow: 0.35},   // 慢慢听出来，那是里面的风
      {kind: 'air', from: ['run', 0], to: ['rest', 1], gain: 0.3},
    ],
    hits: [{kind: 'knock', at: ['rest', 0.07], gain: 0.75, size: 0.4}, ...seams], sprinkles: [],
  },
  grade: {...studio, bloom: 0.09, contrast: 1.12, saturation: 1.06, vignette: 0.22, highlights: [1.03, 1, 0.94], shadows: [0.94, 0.99, 1.08]}, air: {haze: 0.0022, veil: 0, disc: 0, stars: 0},
  createPath: (timeline: Timeline) => ({cameraAt: follow(timeline, createRig(timeline, camera), marbleAt), lightAt: () => light, subjectAt: marbleAt}),
  focus: (path, t) => { const {eye} = path.cameraAt(t), at = marbleAt(t); const distance = Math.hypot(eye[0] - at[0], eye[1] - at[1], eye[2] - at[2]); return {distance, blur: 0.45 * ease(2, 7, distance)}; },
  follow: (_, t) => ({at: marbleAt(t), radius: RADIUS * 1.05}),
  build,
};
