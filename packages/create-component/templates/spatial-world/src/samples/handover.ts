/**
 * 递一杯茶：一只手伸进来拿起杯子，放到另一只小手的掌心里。`stage/hand.ts` 的手怎么演才像人，看两张动作表。
 *
 * 像人不像机械臂，靠四件事：
 *   先张开再握（curl 是负数），握紧以后停一下才提；
 *   路线走弧线，到地方之前先慢下来；
 *   东西有分量：落到掌心那一刻，接的手往下一沉，再托回来；
 *   放手的人先松开、停一停，确认对方拿稳了才走。
 */
import {cinema, studio} from '../stage/cinema';
import {createCarry, createHand, createReach, type Grasp, type HandKey} from '../stage/hand';
import {add, ease, hex, mix3, type V3} from '../stage/maths';
import {createShadow, createSolids} from '../stage/solids';
import {wood} from '../stage/surfaces';
import {createRig, follow, sunAt} from '../stage/timeline';
import type {CameraKey, Light, Path, World} from '../stage/types';

/** 杯子原来放在哪；它有多粗；大手握在离杯底多高的地方；小手在哪接 */
const [CUP, RADIUS, HIGH, PALM]: [V3, number, number, V3] = [[0.75, 0, 0], 0.205, 0.29, [-0.72, 0.62, 0]];
/** 杯子落在掌心偏手指那边，不压着大拇指根 */
const over = (x: number, y: number, z = 0): V3 => [PALM[0] + 0.07 + x, PALM[1] + HIGH + 0.01 + y, PALM[2] - 0.03 + z];

/** 大手从右前方伸来，虎口朝上，手指绕到杯子背后 */
const [AWAY, FACING]: [V3, V3] = [[-0.93, 0, -0.36], [-0.36, 0, 0.93]];
const giver: HandKey[] = [
  {beat: 'in', at: 0, to: [3.3, 0.95, 0.9], fingers: [-0.9, -0.25, -0.3], palm: [-0.3, -0.5, 0.8], shape: 'loose'},
  {beat: 'in', at: 0.5, to: [1.54, 0.46, 0.17], fingers: AWAY, palm: FACING, shape: 'grip', curl: -60},
  {beat: 'in', at: 0.62, to: [1.5, 0.44, 0.16], fingers: AWAY, palm: FACING, shape: 'grip', curl: -60},
  {beat: 'in', at: 0.9, to: [CUP[0] + 0.05, HIGH, -0.1], fingers: AWAY, palm: FACING, shape: 'grip', curl: -60},
  {beat: 'lift', at: 0.12, to: [CUP[0], HIGH, 0], fingers: AWAY, palm: FACING, shape: 'grip'},
  {beat: 'lift', at: 0.32, to: [CUP[0], HIGH, 0], fingers: AWAY, palm: FACING, shape: 'grip'},
  {beat: 'lift', at: 0.68, to: [0.55, 0.92, 0.1], fingers: AWAY, palm: FACING, shape: 'grip'},
  {beat: 'give', at: 0.06, to: over(0.08, 0.42), fingers: AWAY, palm: FACING, shape: 'grip'},
  {beat: 'give', at: 0.22, to: over(0, 0.34), fingers: AWAY, palm: FACING, shape: 'grip'},
  {beat: 'give', at: 0.46, to: over(0, 0), fingers: AWAY, palm: FACING, shape: 'grip'},
  {beat: 'give', at: 0.56, to: over(0, -0.09), fingers: AWAY, palm: FACING, shape: 'grip'},
  {beat: 'give', at: 0.7, to: over(0, -0.05), fingers: AWAY, palm: FACING, shape: 'grip'},
  {beat: 'give', at: 0.95, to: over(0.03, -0.05, -0.08), fingers: AWAY, palm: FACING, shape: 'grip', curl: -60},
  {beat: 'keep', at: 0.08, to: over(0.05, -0.05, -0.1), fingers: AWAY, palm: FACING, shape: 'grip', curl: -60},
  {beat: 'keep', at: 0.36, to: over(0.95, 0.02, 0.2), fingers: AWAY, palm: FACING, shape: 'grip', curl: -50},
  {beat: 'keep', at: 1, to: over(3.6, 0.1, 1.2), fingers: [-0.9, -0.2, -0.36], palm: [-0.3, -0.4, 0.86], shape: 'loose'},
];
/** 小手从左前方伸来，掌心朝上 */
const [OUT, UP]: [V3, V3] = [[0.93, 0.02, -0.36], [0, 1, 0]];
const taker: HandKey[] = [
  {beat: 'lift', at: 0.35, to: [-3.4, 0.35, 1], fingers: [0.9, 0.3, -0.3], palm: [0.2, 0.8, 0.5], shape: 'loose'},
  {beat: 'give', at: 0, to: add(PALM, [-0.12, 0.05, 0.05]), fingers: OUT, palm: UP, shape: 'open'},
  {beat: 'give', at: 0.2, to: PALM, fingers: OUT, palm: UP, shape: 'open'},
  {beat: 'give', at: 0.46, to: PALM, fingers: OUT, palm: UP, shape: 'open', curl: 3},
  {beat: 'give', at: 0.56, to: add(PALM, [0, -0.09, 0]), fingers: OUT, palm: UP, shape: 'open', curl: 8},
  {beat: 'give', at: 0.7, to: add(PALM, [0, -0.05, 0]), fingers: OUT, palm: UP, shape: 'open', curl: 8},
  {beat: 'keep', at: 0.12, to: add(PALM, [0, -0.05, 0]), fingers: OUT, palm: UP, shape: 'open', curl: 10},
  {beat: 'keep', at: 0.85, to: add(PALM, [-0.28, 0.24, 0.35]), fingers: OUT, palm: UP, shape: 'open', curl: 13},
  {beat: 'keep', at: 1, to: add(PALM, [-0.28, 0.25, 0.36]), fingers: OUT, palm: UP, shape: 'open', curl: 13},
];

const camera: CameraKey[] = [   // 相对杯子写
  {beat: 'in', at: 0, eye: [-0.5, 0.8, 3.6], look: [0.38, 0.1, 0], fov: 28},
  {beat: 'lift', at: 0.25, eye: [-0.25, 0.9, 3.4], look: [0.2, 0.02, 0], fov: 27},
  {beat: 'give', at: 0.4, eye: [0.4, 1.15, 3.7], look: [0.06, -0.14, 0], fov: 28},
  {beat: 'keep', at: 1, eye: [0.6, 1.1, 2.7], look: [-0.05, -0.1, 0], fov: 26},
];
const light: Light = {sun: sunAt(33, -118), sunColor: [2.5, 1.95, 1.4], zenith: [0.04, 0.042, 0.052], horizon: [0.12, 0.096, 0.078], glow: [0.35, 0.22, 0.12], fog: 0};
const air = {haze: 0, veil: 0, disc: 0, stars: 0};

type Handover = Path & {giver(t: number): Grasp; taker(t: number): Grasp; lifted: number; landed: number};

export const world: World<Handover> = {
  story: {
    title: '递一杯茶', description: '一只手拿起杯子，放进另一只小手的掌心。',
    beats: [{id: 'in', seconds: 2.4, label: '手伸进来，握住杯子'}, {id: 'lift', seconds: 2, label: '停一下，提起来'}, {id: 'give', seconds: 3, label: '落进小手的掌心'}, {id: 'keep', seconds: 2.6, label: '松手，捧近'}],
    words: {}, narration: [],
    sound: {
      layers: [{kind: 'air', from: ['in', 0], to: ['keep', 1], gain: 0.45}],
      hits: [{kind: 'paper', at: ['in', 0.35], gain: 0.2}, {kind: 'click', at: ['lift', 0.12], gain: 0.35}, {kind: 'slide', at: ['lift', 0.3], gain: 0.25}, {kind: 'thud', at: ['give', 0.46], gain: 0.3}],
      sprinkles: [], pads: [{from: ['in', 0], to: ['keep', 1], notes: [131, 196, 247], gain: 0.4}],
    },
  },
  air,
  look: cinema({grade: {...studio, contrast: 1.08, vignette: 0.24}, air, extras: () => ({focus: (path, t) => {
    const {eye} = path.cameraAt(t);
    const at = path.subjectAt!(t);
    return {distance: Math.hypot(eye[0] - at[0], eye[1] - at[1], eye[2] - at[2]) - 0.15, blur: 0.4};
  }})}),
  createPath(timeline) {
    const [give, take] = [createReach(timeline, giver), createReach(timeline, taker)];
    const [lifted, landed] = [timeline.when('lift', 0.28), timeline.when('give', 0.46)];
    const subjectAt = (t: number): V3 => mix3(t < lifted ? [CUP[0], HIGH, 0] : give(Math.min(t, landed)).to, add(take(t).to, [0, HIGH, 0]), ease(landed - 0.2, landed + 0.6, t));
    return {timeline, lightAt: () => light, subjectAt, cameraAt: follow(timeline, createRig(timeline, camera), subjectAt), giver: give, taker: take, lifted, landed};
  },

  build(stage) {
    const {three} = stage;
    const table = createSolids(stage, {geometry: new three.BoxGeometry(16, 0.4, 6), ...wood({color: hex('#4b3b2c'), scale: 0.45})});
    table.place(0, [0, -0.2, -0.6]);
    // 墙上一块斜斜的窗光，虚掉以后只剩“有个窗户”的感觉
    const wall = createSolids(stage, {
      geometry: new three.PlaneGeometry(30, 14), color: hex('#8b7a63'), roughness: 0.95,
      surface: /* glsl */ `{
        albedo *= .85 + .3*noiseOn(vWorld*.12, n).r;
        vec2 p = vec2(vWorld.x + vWorld.y*.35 + 1.1, vWorld.y - 1.75);
        vec2 pane = smoothstep(vec2(.06), vec2(.2), abs(fract(p/vec2(1.5, 1.7)) - .5)*-1. + .5);
        float window = pane.x*pane.y*smoothstep(1.6, 1.4, abs(p.x))*smoothstep(1.8, 1.6, abs(p.y));
        glow += vec3(1., .72, .42)*window*.62*(.8 + .3*noiseOn(vWorld*.2 + uTime*.004, n).a);
      }`,
    });
    wall.place(0, [0, 4, -4.6]);

    // 杯子：里外一整圈，上半截挂釉，下半截露着泥
    const outline: [number, number][] = [[0, 0.03], [0.1, 0.03], [0.115, 0], [0.135, 0], [0.145, 0.035], [0.182, 0.09], [0.2, 0.2], [0.203, 0.42], [0.21, 0.575], [0.2, 0.59], [0.188, 0.575], [0.18, 0.42], [0.176, 0.2], [0.14, 0.09], [0, 0.07]];
    const cup = createSolids(stage, {
      geometry: new three.LatheGeometry(new three.SplineCurve(outline.map(p => new three.Vector2(...p))).getPoints(120), 96), color: hex('#b98a63'), roughness: 0.85,
      surface: /* glsl */ `{
        vec4 hand = ownNoise(1.4), grit = ownNoise(9.);
        float line = vLocal.y - .19 - .05*sin(atan(vLocal.z, vLocal.x)*2. + 1.) - .05*(hand.g - .5);
        float glaze = smoothstep(-.004, .004, line);
        albedo = mix(albedo*(.75 + .5*grit.b), mix(vec3(.035, .12, .13), vec3(.16, .3, .27), smoothstep(.0, .3, line)*hand.r*1.4), glaze);
        albedo = mix(albedo, vec3(.42, .3, .2), glaze*smoothstep(.565, .59, vLocal.y)*.7);     // 杯口釉薄，透出泥的颜色
        rough = mix(.9, .16 + .15*hand.b, glaze);
        n = ownBump(n, mix(7., 1.2, glaze), mix(.0015, .004, glaze));
      }`,
    });
    const tea = createSolids(stage, {geometry: new three.CircleGeometry(0.181, 64).rotateX(-Math.PI / 2).translate(0, 0.525, 0), color: hex('#8a4512'), roughness: 0.08});
    for (const one of [cup, tea]) one.mesh.matrixAutoUpdate = false;

    const big = createHand(stage, {elbow: [5.6, 1.1, 2.4], grip: RADIUS, skin: hex('#c98f68'), sleeve: hex('#2f4358')});
    const small = createHand(stage, {elbow: [-5, 0.1, 2.3], size: 0.84, skin: hex('#b87a55'), sleeve: hex('#a8683a')});

    const parts = [table, wall, cup, tea, ...big.parts, ...small.parts];
    const shadow = createShadow(stage, [table, cup, ...big.parts, ...small.parts], {center: [0, 0.6, 0], reach: 3.4, size: 2048, soft: 0.09});
    shadow.cover(...parts);
    return {
      objects: [shadow.mesh, table.mesh, wall.mesh, cup.mesh, tea.mesh, big.group, small.group],
      update(path, t) {
        big.update(path.giver(t));
        small.update(path.taker(t));
        // 先跟大手走，落到掌心那一刻起跟小手走
        createCarry(three, CUP, [{by: path.giver, from: path.lifted, to: path.landed}, {by: path.taker, from: path.landed, to: Infinity}])(t, cup.mesh.matrix);
        tea.mesh.matrix.copy(cup.mesh.matrix);
        shadow.refresh();
      },
      dispose() { for (const part of [table, wall, cup, tea, big, small, shadow]) part.dispose(); },
    };
  },
};
