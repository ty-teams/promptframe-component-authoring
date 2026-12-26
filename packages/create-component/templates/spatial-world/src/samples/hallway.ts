/**
 * 别掉下去：第一视角。凑近看桌上的皮球，走廊那头的门砰地关上，球滚下桌子；追几步，被弹开的门撞歪，屏住气看球停在楼梯口。
 * `stage/eyes.ts` 怎么用，看下面 createPath 里的几张表。
 *
 * 看着像真人的眼睛，靠四件事：
 *   先听见，再转头：门响以后隔 0.14 秒目光才动；
 *   跑的时候一直盯着球，颠的是身体，球稳稳在画面中间；
 *   撞那一下目光被甩开，身体歪出去，再自己找回来；
 *   屏住气那几秒 breath 是 0，画面一点不动，比一直抖更紧张。
 * 换成别的：追的东西改 rolling，路和障碍改 body 与 door，几步改 STEPS，脚步声会跟着走。
 */
import {cinema, studio} from '../stage/cinema';
import {createEyes} from '../stage/eyes';
import {createFloor} from '../stage/floor';
import {curve, curve3, ease, hex, type V3} from '../stage/maths';
import {createPoints} from '../stage/points';
import {createShadow, createSolids} from '../stage/solids';
import {clay, lacquer, wood} from '../stage/surfaces';
import {sunAt, type Timeline} from '../stage/timeline';
import type {Light, Path, World} from '../stage/types';

/** 走廊朝 -z。单位是米：半宽、天花板、楼梯口、门合页在哪、门多宽、桌面多高、球的半径 */
const [HALF, TALL, EDGE, HINGE, WIDE, TOP, BALL] = [1.1, 2.7, -7.6, -4.5, 0.8, 0.78, 0.12];
/** 左墙的窗：在哪，比平常低多少。最后一扇挨着楼梯，太阳正好照到球停下的地方 */
const WINDOWS = [[0.1, 0], [-2.7, 0], [-5.4, 0], [-8.08, 0.5]] as const;
/** 从 at 到 to 跑几步，画面的颠簸和脚步声都照它 */
const STEPS = {beat: 'chase', at: 0.2, to: 0.92, count: 6};
const BUMP = 0.92;

/** 球：桌上滚起来、掉下去、弹几下、一路滚到楼梯口，在边上晃两晃 */
function rolling(timeline: Timeline) {
  const {when} = timeline;
  const [start, off] = [when('hear', 0.32), when('hear', 0.88)];
  const land = off + Math.sqrt((2 * TOP) / 9.8);
  const at = [start, start + 0.35, off, land, when('chase', BUMP), when('hold', 0.18), when('hold', 0.3), when('hold', 0.42), when('hold', 0.54), when('hold', 0.64)];
  const place = curve3(at, [[-0.78, 0, 0.15], [-0.78, 0, 0.06], [-0.78, 0, -0.55], [-0.76, 0, -1.08], [0.02, 0, -6], [0.1, 0, -7.38], [0.11, 0, EDGE - 0.022], [0.11, 0, EDGE + 0.008], [0.11, 0, EDGE - 0.01], [0.11, 0, EDGE - 0.004]]);
  const height = (t: number) => {
    if (t < off) return TOP;
    if (t < land) return TOP - 4.9 * (t - off) ** 2;
    let [from, speed] = [land, 9.8 * (land - off) * 0.55];
    while (speed > 0.4) {
      const long = speed / 4.9;
      if (t < from + long) return speed * (t - from) - 4.9 * (t - from) ** 2;
      from += long;
      speed *= 0.55;
    }
    return 0;
  };
  return (t: number): V3 => { const [x, , z] = place(t); return [x, height(t) + BALL, z]; };
}

type Hallway = Path & {ball(t: number): V3; door(t: number): number; bump: number};

const light: Light = {sun: sunAt(33, -60), sunColor: [4.6, 3.3, 2], zenith: [0.062, 0.07, 0.088], horizon: [0.17, 0.155, 0.14], glow: [0.25, 0.18, 0.1], fog: 0};
const air = {haze: 0, veil: 0, disc: 0, stars: 0};

export const world: World<Hallway> = {
  story: {
    title: '别掉下去', description: '第一视角：桌上的皮球滚下来，沿着走廊追过去，看它停在楼梯口。',
    beats: [{id: 'look', seconds: 3.4, label: '凑近看桌上的球'}, {id: 'hear', seconds: 1.7, label: '门响，转头'}, {id: 'chase', seconds: 2.9, label: '球滚下去，追'}, {id: 'hold', seconds: 5.4, label: '停住，屏息'}],
    words: {}, narration: [],
    sound: {
      spaces: [{from: ['look', 0], kind: 'ear'}, {from: ['hear', 0], kind: 'hall'}, {from: ['hold', 0.2], kind: 'tube'}],   // 凑近看球，耳边很静；门一响，走廊才有了大小；到楼梯口，底下是空的
      layers: [
        {kind: 'hum', from: ['look', 0], to: ['chase', 0.9], gain: 0.5}, {kind: 'air', from: ['look', 0], to: ['chase', 0.95], gain: 0.9},
        {kind: 'rumble', from: ['chase', 0.2], to: ['hold', 0.24], gain: 0.22}, {kind: 'air', from: ['hold', 0.82], to: ['hold', 1], gain: 0.9},
      ],
      hits: [
        {kind: 'knock', at: ['hear', 0], gain: 0.9, space: 'tube'}, {kind: 'thud', at: ['hear', 0], gain: 0.8}, {kind: 'click', at: ['hear', 0.09], gain: 0.3},   // 门板那一声从楼那头传来，拖得长；闷响留在走廊，放进长筒会轰
        {kind: 'slide', at: ['hear', 0.4], gain: 0.3},
        {kind: 'knock', at: ['chase', 0.047], gain: 0.5}, {kind: 'knock', at: ['chase', 0.198], gain: 0.3}, {kind: 'knock', at: ['chase', 0.281], gain: 0.16},   // 球弹的三下
        ...Array.from({length: STEPS.count}, (_, k) => ({kind: 'thud' as const, at: ['chase', STEPS.at + ((STEPS.to - STEPS.at) * k) / STEPS.count] as const, gain: 0.3 + 0.06 * (k % 2)})),
        {kind: 'whoosh', at: ['chase', 0.8], gain: 0.4}, {kind: 'thud', at: ['chase', BUMP], gain: 1}, {kind: 'knock', at: ['chase', BUMP], gain: 0.7}, {kind: 'slide', at: ['hold', 0.03], gain: 0.2},
        {kind: 'click', at: ['hold', 0.3], gain: 0.22}, {kind: 'click', at: ['hold', 0.54], gain: 0.12}, {kind: 'chime', at: ['hold', 0.84], gain: 0.22},
      ],
      sprinkles: [{kind: 'ticks', from: ['look', 0], to: ['look', 1], perSecond: 1.5, gain: 0.4}],
      pads: [{from: ['hold', 0.2], to: ['hold', 0.82], notes: [110, 164.8], gain: 0.5}, {from: ['hold', 0.8], to: ['hold', 1], notes: [196, 246.9, 293.7], gain: 0.6}],
    },
  },
  air,
  look: cinema<Hallway>({
    // 撞上那几帧快门收小，不然糊成一团
    grade: (t, path) => ({...studio, exposure: 1.2, contrast: 1.12, vignette: 0.24, bloom: 0.22, bloomFrom: 1.4, saturation: 1.05, shutter: Math.abs(t - path.bump - 0.08) < 0.2 ? 0.12 : 0.4}),
    air,
    extras: () => ({focus: (path, t) => {
      const [a, b] = [path.cameraAt(t).eye, path.ball(t)];
      const {when} = path.timeline;
      return {distance: Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), blur: 0.22 * (1 - ease(when('hear', 0.05), when('hear', 0.4), t)) + 0.3 * ease(when('hold', 0.3), when('hold', 0.6), t)};
    }}),
  }),
  createPath: timeline => {
    const ball = rolling(timeline);
    const {when} = timeline;
    const slam = when('hear', 0);
    const bump = when('chase', BUMP);
    /** 门开多大，弧度：先虚掩着，被风带上，弹回来一条缝；人跑到跟前时又被吹开 */
    const door = curve([slam - 0.24, slam, slam + 0.3, when('chase', 0.5), bump - 0.34, bump + 0.01, bump + 0.4, bump + 1], [0.7, 0, 0.16, 0.1, 0.16, 1.36, 1.1, 1.16]);
    return {
      timeline, ball, door, bump, lightAt: () => light,
      cameraAt: createEyes(timeline, {
        body: [
          {beat: 'look', at: 0, eye: [0.42, 1.5, 0.75]},
          {beat: 'look', at: 0.8, eye: [-0.16, 1.2, 0.5]},      // 弯腰凑近
          {beat: 'hear', at: 0.1, eye: [-0.16, 1.2, 0.5]},
          {beat: 'hear', at: 0.5, eye: [0, 1.44, 0.54]},        // 一惊，直起身
          {beat: 'chase', at: 0.12, eye: [0.05, 1.46, 0.5]},
          {beat: 'chase', at: 0.24, eye: [0.06, 1.45, 0.24]},
          {beat: 'chase', at: 0.87, eye: [0.36, 1.44, -3.78]},
          {beat: 'chase', at: BUMP, eye: [0.4, 1.44, -4]},        // 撞停：前一行还在全速，这一行就站住了
          {beat: 'hold', at: 0.02, eye: [-0.3, 1.36, -3.95]},   // 撞歪出去，退半步
          {beat: 'hold', at: 0.16, eye: [-0.4, 1.42, -4.15]},
          {beat: 'hold', at: 0.48, eye: [-0.18, 1.48, -6]},     // 轻手轻脚凑过去，看得见楼梯往下
          {beat: 'hold', at: 0.62, eye: [-0.15, 1.45, -6.2]},   // 从这里起一动不动
        ],
        gaze: [
          {beat: 'look', at: 0, to: [-HALF, 1.5, -0.05], fov: 52},
          {beat: 'look', at: 0.12, to: ball, takes: 2, fov: 34},                    // 目光慢慢落到球上，越看越近
          {beat: 'hear', at: 0.08, to: [HALF, 1.35, HINGE + WIDE / 2], fov: 42},    // 听见了才转头
          {beat: 'hear', at: 0.62, to: ball, fov: 56},                              // 桌上有动静，转回来，从这里起一直盯着球
          {beat: 'chase', at: 0.16, to: ball, takes: 0.8, fov: 58},
          {beat: 'chase', at: BUMP, to: {yaw: -27, pitch: -20}, takes: 0.16, roll: -10},   // 撞得甩开头
          {beat: 'hold', at: 0.03, to: ball, takes: 0.6, fov: 50, roll: 0},
          {beat: 'hold', at: 0.26, to: ball, takes: 1.9, fov: 33},                  // 盯紧
          {beat: 'hold', at: 0.8, to: ball, takes: 1, fov: 38},                     // 松一口气
        ],
        breath: [{beat: 'look', at: 0, much: 0.35}, {beat: 'hear', at: 0.1, much: 0.35}, {beat: 'hear', at: 0.5, much: 1}, {beat: 'hold', at: 0.12, much: 1.3}, {beat: 'hold', at: 0.3, much: 0}, {beat: 'hold', at: 0.78, much: 0}, {beat: 'hold', at: 0.9, much: 1.1}],
        steps: [STEPS],
        hits: [{beat: 'hear', at: 0, much: 0.18}, {beat: 'chase', at: BUMP, much: 1.2, takes: 0.26}],
      }),
    };
  },
  build(stage) {
    const {three} = stage;
    type Bar = [V3, V3];   // 中心、长宽高
    const boxes = (bars: Bar[], matter: Partial<Parameters<typeof createSolids>[1]> & {color: V3}) => {
      const one = createSolids(stage, {geometry: new three.BoxGeometry(1, 1, 1), count: bars.length, ...matter});
      bars.forEach(([at, size], i) => one.place(i, at, size));
      one.commit();
      return one;
    };
    const single = (input: Parameters<typeof createSolids>[1], at: V3 = [0, 0, 0], turn: V3 = [0, 0, 0]) => {
      const one = createSolids(stage, input);
      one.place(0, at, [1, 1, 1], turn);
      one.commit();
      return one;
    };
    /** 边角磨圆的板子，躺着，底面在 y = 0 */
    const slab = (w: number, h: number, d: number, r = 0.006) => {
      const [x, y] = [w / 2 - r, d / 2 - r];
      const shape = new three.Shape([[-x, -y], [x, -y], [x, y], [-x, y]].map(p => new three.Vector2(p[0], p[1])));
      return new three.ExtrudeGeometry(shape, {depth: h - r * 2, bevelSize: r, bevelThickness: r, bevelSegments: 4}).rotateX(-Math.PI / 2).translate(0, r, 0);
    };

    // ---- 屋子。离窗越远越暗，墙角再暗一点：这几行乘在每样大件上，屋里才有纵深
    const room = /* glsl */ `
      float roomLight(vec3 p){
        float near = 0.;
        ${WINDOWS.map(([z]) => `near += exp(-pow((p.z - (${z.toFixed(1)}))/1.15, 2.));`).join(' ')}
        return .42 + .5*near;
      }
      float seam(float d){ return .6 + .4*smoothstep(0., .45, abs(d)); }`;
    const plaster = {
      color: hex('#d9cbb0'), roughness: 0.93, declare: room,
      surface: /* glsl */ `{
        vec4 a = noiseOn(vWorld*.6, n);
        albedo *= .88 + .2*a.r;
        n = bumped(n, vWorld*2.4, .0018);
        // 下半截是刷了漆的木墙裙
        float low = step(vWorld.y, 1.)*step(abs(n.y), .5);
        float along = abs(n.x) > .5 ? vWorld.z : vWorld.x, groove = abs(fract(along/.14) - .5)*.14;
        albedo = mix(albedo, vec3(.17, .25, .2)*(.82 + .3*a.g)*(1. - .5*smoothstep(.062, .068, groove)*fadeDetail(vec2(along/.14))), low);
        rough = mix(rough, .5, low);
        albedo *= roomLight(vWorld)*seam(vWorld.y - ${TALL.toFixed(1)})*mix(1., seam(vWorld.y), smoothstep(-8.6, -7.2, vWorld.z));
      }`,
    };
    /** 一面墙，u 是沿着走廊往前多远，holes 是洞：[从, 到, 底, 顶] */
    const wall = (from: number, to: number, top: number, holes: number[][]) => {
      const rect = ([a, b, c, d]: number[]) => [[a!, c!], [b!, c!], [b!, d!], [a!, d!]].map(p => new three.Vector2(p[0], p[1]));
      const shape = new three.Shape(rect([from, to, -2, top]));
      shape.holes = holes.map(hole => new three.Path(rect(hole)));
      return new three.ExtrudeGeometry(shape, {depth: 0.18, bevelEnabled: false});
    };
    const openings = WINDOWS.map(([z, low]) => [-z - 0.52, -z + 0.52, 0.98 - low, 2.26 - low]);
    const left = single({geometry: wall(-3, 10.6, 5, openings).rotateY(Math.PI / 2).translate(-HALF - 0.18, 0, 0), ...plaster});
    const right = single({geometry: wall(-3, 10.6, TALL, [[-HINGE - WIDE, -HINGE, 0, 2.06]]).rotateY(Math.PI / 2).translate(HALF, 0, 0), ...plaster});
    const end = single({geometry: wall(-1.4, 1.4, 5, [[-0.62, 0.62, 0.35, 2.2]]).translate(0, 0, -10.6), ...plaster});
    const ceiling = single({geometry: new three.PlaneGeometry(2.4, 14).rotateX(Math.PI / 2), color: hex('#d8d0c0'), roughness: 0.95, declare: room, surface: 'albedo *= (.9 + .14*noiseOn(vWorld*.5, n).r)*roomLight(vWorld)*seam(1.1 - abs(vWorld.x)); glow += albedo*vec3(.34, .3, .25);'}, [0, TALL, -3.8]);
    const floor = createFloor(stage, {
      color: hex('#8a5a33'), wet: 0.38, rough: 0.28, declare: room,
      surface: /* glsl */ `
        if (p.y < ${EDGE.toFixed(2)}) discard;
        float row = floor(p.x/.12), shift = fract(sin(row*12.9898)*43758.5), board = floor(p.y/1.3 + shift), pick = fract(sin(row*7.13 + board*31.7)*9631.7);
        vec4 grainy = texture2D(uNoise, vec2(p.x*5., p.y*.45) + pick*9.), hair = texture2D(uNoise, vec2(p.x*22., p.y*1.1) + pick*5.);
        albedo = uColor*(.62 + .55*pick)*(.68 + .4*grainy.g + .25*hair.b);
        vec2 along = vec2(fract(p.x/.12), fract(p.y/1.3 + shift)), gap = min(along, 1. - along)*vec2(.12, 1.3);
        float line = smoothstep(.0035, .001, min(gap.x, gap.y))*fadeDetail(vec2(p.x/.12, 0.));
        albedo *= (1. - .65*line)*roomLight(vWorld)*seam(1.1 - abs(p.x));
        wet *= (.75 + .5*grainy.r)*(1. - .8*line);`,
    });

    // ---- 白漆的木条：窗框、窗棂、窗台、踢脚线、墙裙压条、门框
    const trims: Bar[] = [
      ...WINDOWS.flatMap(([z, low]) => ([
        [[-1.15, 1.62, z], [0.05, 1.28, 0.035]], [[-1.15, 1.82, z], [0.045, 0.03, 1.04]],
        [[-1.15, 1.62, z - 0.5], [0.06, 1.28, 0.05]], [[-1.15, 1.62, z + 0.5], [0.06, 1.28, 0.05]], [[-1.15, 2.24, z], [0.06, 0.05, 1.04]], [[-1.14, 0.985, z], [0.24, 0.035, 1.14]],
        [[-1.085, 1.62, z - 0.56], [0.035, 1.38, 0.08]], [[-1.085, 1.62, z + 0.56], [0.035, 1.38, 0.08]], [[-1.085, 2.31, z], [0.04, 0.09, 1.24]],
      ] as Bar[]).map(([[x, y, along], size]): Bar => [[x, y - low, along], size])),
      ...[-0.56, 0, 0.56].map((x): Bar => [[x, 1.27, -10.5], [0.04, 1.86, 0.05]]), [[0, 0.36, -10.46], [1.3, 0.04, 0.2]], [[0, 1.5, -10.5], [1.2, 0.035, 0.045]],
      [[-1.085, 0.07, -2.3], [0.03, 0.14, 10.6]], [[1.085, 0.07, 0], [0.03, 0.14, 7.4]], [[1.085, 0.07, -6.09], [0.03, 0.14, 3.02]],
      [[-1.08, 1.01, -2.3], [0.045, 0.04, 10.6]], [[1.08, 1.01, 0], [0.045, 0.04, 7.4]], [[1.08, 1.01, -6.09], [0.045, 0.04, 3.02]],
      [[1.09, 1.06, HINGE - 0.04], [0.06, 2.12, 0.08]], [[1.09, 1.06, HINGE + WIDE + 0.04], [0.06, 2.12, 0.08]], [[1.09, 2.1, HINGE + WIDE / 2], [0.06, 0.09, 0.96]],
    ];
    const trim = boxes(trims, {...lacquer({color: hex('#d8d0be')}), roughness: 0.4, declare: room, surface: 'albedo *= roomLight(vWorld);'});
    const outside = {
      geometry: new three.PlaneGeometry(1, 1), color: [0, 0, 0] as V3,
      // 窗外：天亮着，低处是没对上焦的树
      surface: '{ vec4 far = noiseOn(vWorld*vec3(.16, .2, .16), n), leaf = noiseOn(vWorld*.3 + .37, n); float tree = smoothstep(-.7, .7, 1.7 + 2.*far.r - vWorld.y); glow = mix(vec3(2.1, 2.2, 2.3), mix(vec3(.5, .72, .26), vec3(1.5, 1.6, .9), smoothstep(.35, .7, leaf.g)), tree*.85); }',
    };
    const views = [single({...outside, geometry: new three.PlaneGeometry(30, 9).rotateY(Math.PI / 2)}, [-4.5, 3, -5]), single({...outside, geometry: new three.PlaneGeometry(14, 9)}, [0, 3, -14])];

    // ---- 楼梯、门、门后的屋子、画框、吊灯
    const oak = {...wood({color: hex('#7a4c2a'), scale: 2.2}), declare: room};
    const stairs = boxes(Array.from({length: 11}, (_, k): Bar => [[0, -0.17 * (k + 1) - 0.5, EDGE - 0.28 * k - (k > 9 ? 0.6 : 0.14)], [2.2, 1, k > 9 ? 1.2 : 0.28]]), {...oak, surface: `${oak.surface} albedo *= roomLight(vWorld)*(n.y > .5 ? 1. : .45)*(1. - .5*smoothstep(0., 1.7, -vWorld.y));`});
    const nosing = boxes([[[0, -0.016, EDGE + 0.004], [2.2, 0.034, 0.05]], ...Array.from({length: 9}, (_, k): Bar => [[0, -0.17 * (k + 1) - 0.012, EDGE - 0.28 * (k + 1) + 0.006], [2.2, 0.026, 0.04]])], {color: hex('#c99a5c'), roughness: 0.45});
    const panel = lacquer({color: hex('#2f5a5c'), scale: 2});
    const door = single({
      geometry: slab(2.03, 0.042, WIDE - 0.01, 0.004).rotateZ(Math.PI / 2).translate(0.042, 1.02, WIDE / 2), ...panel, roughness: 0.38, declare: room,
      surface: `${panel.surface}{ vec2 q = abs(vec2(vLocal.z - .4, abs(vLocal.y - 1.02) - .46)) - vec2(.25, .34); float e = max(q.x, q.y); albedo *= (1. - .5*smoothstep(.014, .0, abs(e)))*(.55 + .45*roomLight(vWorld)); glow += albedo*.16; }`,
    }, [HALF, 0, HINGE]);
    const knob = single({geometry: new three.SphereGeometry(0.03, 32, 24), color: hex('#c9a04a'), metal: 1, roughness: 0.25});
    const beyond = single({geometry: new three.PlaneGeometry(3, 2.8).rotateY(-Math.PI / 2), color: hex('#6d86a0'), roughness: 1, surface: 'glow += vec3(.32, .42, .55)*(.35 + .9*exp(-3.*dot(vLocal.yz - vec2(.3, -.2), vLocal.yz - vec2(.3, -.2))));'}, [2.4, 1.4, HINGE + 0.4]);
    const frames = [-0.3, -1.45, -2.35, -5.5, -6.5];
    const wood2 = wood({color: hex('#4a2f1c'), scale: 5, along: 'y'});
    const frame = boxes(frames.map((z, i): Bar => [[1.085, 1.62 + 0.04 * (i % 2), z], [0.03, 0.62 - 0.12 * (i % 2), 0.46 + 0.1 * (i % 3)]]), wood2);
    const print = boxes(frames.map((z, i): Bar => [[1.068, 1.62 + 0.04 * (i % 2), z], [0.012, 0.54 - 0.12 * (i % 2), 0.38 + 0.1 * (i % 3)]]), {
      color: hex('#e8dfcc'), roughness: 0.6, pick: i => [i / 5, (i * 0.37) % 1, 0, 0],
      // 五张色块画，每张颜色不同
      surface: '{ vec2 q = vec2(-vLocal.z, vLocal.y); vec3 a = mix(vec3(.6, .2, .1), vec3(.12, .3, .4), vPick.x), b = mix(vec3(.75, .5, .16), vec3(.2, .34, .2), vPick.y); if (max(abs(q.x), abs(q.y)) < .38) { albedo = mix(albedo, b, step(q.y, .12*sin(q.x*5. + vPick.x*9.))); albedo = mix(albedo, a, step(length(q - vec2(.12 - .3*vPick.y, .16)), .11)); } }',
    });
    const cords = boxes([-1.3, -4.1, -6.8].map((z): Bar => [[0, 2.5, z], [0.008, 0.4, 0.008]]), {color: hex('#1c1815')});
    const globes = createSolids(stage, {geometry: new three.SphereGeometry(0.13, 48, 32), count: 3, color: hex('#efe9dc'), roughness: 0.25, surface: 'glow += vec3(.16, .14, .11);'});
    [-1.3, -4.1, -6.8].forEach((z, i) => globes.place(i, [0, 2.24, z]));
    globes.commit();

    // ---- 桌子和桌上的东西
    const desk = wood({color: hex('#8e5a30'), scale: 2.4, along: 'z'});
    const table = single({geometry: slab(0.52, 0.035, 1.3, 0.01), ...desk}, [-0.82, TOP - 0.035, 0.1]);
    const legs = boxes([[-1.04, 0.68], [-0.6, 0.68], [-1.04, -0.48], [-0.6, -0.48]].map(([x, z]): Bar => [[x!, 0.37, z!], [0.045, 0.745, 0.045]]), wood({color: hex('#6f4424'), scale: 3, along: 'y'}));
    const books = [
      single({geometry: slab(0.2, 0.036, 0.27, 0.004), ...clay({color: hex('#35566b'), scale: 6})}, [-0.9, TOP, 0.44], [0, 0.12, 0]),
      single({geometry: slab(0.17, 0.03, 0.24, 0.004), ...clay({color: hex('#c08a3a'), scale: 6})}, [-0.89, TOP + 0.036, 0.45], [0, -0.16, 0]),
    ];
    const pot = single({geometry: new three.LatheGeometry([[0, 0], [0.05, 0], [0.066, 0.09], [0.073, 0.098], [0.07, 0.11], [0.058, 0.1], [0, 0.092]].map(p => new three.Vector2(p[0], p[1])), 64), ...clay({color: hex('#b5603a'), scale: 5})}, [-0.96, TOP, -0.2]);
    const green = clay({color: hex('#4d7a34'), scale: 6});
    const leaves = createSolids(stage, {geometry: new three.SphereGeometry(0.04, 24, 16).scale(0.2, 2, 0.6).translate(0, 0.075, 0), count: 17, ...green, through: hex('#7fae3a'), deep: 0.05});
    for (let i = 0; i < 17; i += 1) leaves.place(i, [-0.96, TOP + 0.09, -0.2], [1, 0.8 + 0.4 * Math.abs(Math.sin(i * 5)), 1], [0, i * 2.4, 0.2 + 0.95 * ((i * 0.37) % 1)]);
    leaves.commit();
    const rubber = lacquer({color: hex('#c22a1c'), scale: 3});
    const ball = single({
      geometry: new three.SphereGeometry(BALL, 96, 64), ...rubber, roughness: 0.3,
      surface: `${rubber.surface}{ // 一圈奶白的宽带，两道细线，滚起来才看得出在转
        vec3 q = normalize(vLocal); float d = dot(q, normalize(vec3(.42, .8, .42)));
        albedo = mix(albedo, vec3(.8, .73, .58), smoothstep(.225, .215, abs(d)));
        albedo = mix(albedo, vec3(.05, .09, .16), smoothstep(.02, .012, abs(abs(d) - .3)));
        rough += .15*ownNoise(9.).b;
      }`,
    });

    /** 第一扇窗前，阳光里浮着的灰 */
    const [sx, sy, sz] = light.sun;
    const dust = createPoints(stage, {count: 260, color: [1.5, 1.15, 0.75], size: 0.0035, drift: 0.1, stagger: 0, place: (_, random) => {
      const [far, y, z] = [random() * 1.7, 1 + random() * 1.24, -0.4 + random()];
      const from: V3 = [-HALF - sx * far, y - sy * far, z - sz * far];
      return {from, to: [from[0] + 0.12 * (random() - 0.3), from[1] - 0.1 * random(), from[2] + 0.2 * (random() - 0.5)]};
    }});

    const solid = [left, end, trim, door, knob, frame, table, legs, ...books, pot, leaves, ball, stairs, nosing, globes, cords];
    const lit = [...solid, right, ceiling, print, floor];
    const shadow = createShadow(stage, solid, {center: [0, 0.6, -4.4], reach: 7, size: 3072, soft: 0.02});
    shadow.cover(...lit);
    const parts = [...solid, right, ceiling, print, ...views, beyond];
    return {
      objects: [shadow.mesh, floor.mesh, ...parts.map(one => one.mesh)],
      front: [dust.points],
      update(path, t, height) {
        const at = path.ball(t);
        // 滚过多远就转多少；差的一点点是让停下时白带朝着人
        ball.place(0, at, [1, 1, 1], [((at[2] - 0.15) / BALL) * 0.986 - 0.5, 0.3, 0.2]);
        const open = path.door(t);
        door.place(0, [HALF, 0, HINGE], [1, 1, 1], [0, -open, 0]);
        knob.place(0, [HALF - (WIDE - 0.08) * Math.sin(open) - 0.045 * Math.cos(open), 1, HINGE + (WIDE - 0.08) * Math.cos(open) - 0.045 * Math.sin(open)]);
        for (const one of [ball, door, knob]) one.commit();
        dust.update({travel: t / path.timeline.total, alpha: 0.7, height});
        shadow.refresh();
      },
      resize: floor.setSize,
      dispose() { for (const part of [...parts, floor, dust, shadow]) part.dispose(); },
    };
  },
};
