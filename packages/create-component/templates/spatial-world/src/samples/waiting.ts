/**
 * 等妈妈回家：男孩守着一杯热饮等人，听见门响抬头，起身把杯子递过去。`stage/actor.ts` 的小人怎么演，看下面两张动作表。
 *
 * 演得像，靠四件事：
 *   一个人动，另一个人也在反应，两张表的时间错开，不同时开始；
 *   先看见，再动身：look 总比 go 和手早一行；
 *   每件事之间留一口气，递过去以后停一停再松手；
 *   镜头跟着戏走：等的时候贴近，门开了才拉开，递杯子时再靠过去。
 */
import {carry, createActing, createActor, wool, type Acting, type ActorLook} from '../stage/actor';
import {cinema, studio} from '../stage/cinema';
import {add, ease, hex, mix, type V3} from '../stage/maths';
import {createShadow, createSolids} from '../stage/solids';
import {clay, lacquer, wood} from '../stage/surfaces';
import {createRig, sunAt, type Timeline} from '../stage/timeline';
import type {CameraKey, Light, Path, World} from '../stage/types';

const BOY: ActorLook = {height: 0.78, heads: 2.9, hair: 'short', hairColor: hex('#4a2c1a'), top: wool({color: hex('#c4602a'), scale: 4}), pants: wool({color: hex('#4a5568'), scale: 4})};
const MUM: ActorLook = {height: 1.08, heads: 3.8, hair: 'bun', hairColor: hex('#3a2118'), skin: hex('#d09a74'), wear: 'skirt', top: wool({color: hex('#cbb58e'), scale: 3}), pants: wool({color: hex('#7c3436'), scale: 3})};

/** 凳面、杯子、桌子、门口、递到哪。杯子的位置都说杯底 */
const [SEAT, CUP, TABLE, DOOR, GIVE]: V3[] = [[-0.62, 0.145, -0.05], [-0.572, 0.3, 0.16], [-0.64, 0.3, 0.29], [0.9, 0.8, -1], [0.17, 0.47, 0.17]];
const up = (p: V3, y: number): V3 => add(p, [0, y, 0]);
/** 两个人面对面，镜头只看得见侧脸。看的点往镜头这边挪一点，脸就让出来了 */
const cheat = (p: V3): V3 => add(p, [0, 0, 0.24]);

const act = (timeline: Timeline) => {
  const boy: Acting = createActing(timeline, BOY, [
    {beat: 'wait', at: 0, sit: SEAT, turn: 34, look: CUP, left: {to: up(CUP, 0.045), thick: 0.042}, right: {to: up(CUP, 0.045), thick: 0.042}, tilt: 7, mood: 'worried'},
    {beat: 'wait', at: 0.3, look: [0.5, 0.75, 1.6], tilt: 0},
    {beat: 'wait', at: 0.7, look: CUP, bend: 5, tilt: -6},
    {beat: 'hear', at: 0.05, look: [0.6, 0.9, 1.1], bend: 0, tilt: 0, mood: 'surprised'},   // 先听见，再转过去找声音
    {beat: 'hear', at: 0.42, look: DOOR},
    {beat: 'hear', at: 0.78, look: t => mum.head(t), mood: 'happy'},
    {beat: 'rise', at: 0.04, look: CUP, left: {to: up(CUP, 0.03), thick: 0.042, take: 'cup'}, takes: 0.4},
    {beat: 'rise', at: 0.27, sit: false, left: {near: [0, 0, 0.21]}, right: {near: [0.01, -0.045, 0.21], hand: 'up'}},
    {beat: 'rise', at: 0.6, look: t => cheat(mum.head(t))},
    {beat: 'walk', at: 0, go: [-0.04, 0, 0.14], turn: 56},
    {beat: 'give', at: 0.02, left: {to: up(GIVE, 0.045)}, right: 'rest', takes: 0.9},
    {beat: 'give', at: 0.5, left: 'rest', takes: 0.9},
    {beat: 'give', at: 0.72, mood: {rise: 0.09, squint: 0.5, mouth: [0.25, 0.13, 0.1, 0]}, tilt: 5},   // 眯起眼笑：自己写几个数
  ]);
  const mum: Acting = createActing(timeline, MUM, [
    {beat: 'wait', at: 0, go: [1.0, 0, -1.6], turn: -8},
    {beat: 'hear', at: 0.36, go: [0.9, 0, -0.95]},
    {beat: 'hear', at: 0.66, look: t => boy.head(t), mood: 'happy'},
    {beat: 'hear', at: 0.8, right: {near: t => [-0.2 + 0.025 * Math.sin(t * 13), 0.2, 0.1], hand: 'front'}, takes: 0.5},   // 挥挥手
    {beat: 'rise', at: 0.36, right: 'rest'},
    {beat: 'rise', at: 0.42, go: [0.37, 0, 0.09], turn: -52},
    {beat: 'give', at: 0.02, look: GIVE, bend: 12},
    {beat: 'give', at: 0.12, left: {to: GIVE, hand: 'up', take: 'cup'}, takes: 0.8},
    {beat: 'give', at: 0.38, look: t => cheat(boy.head(t)), tilt: 6},
    {beat: 'give', at: 0.6, left: {near: [0.05, -0.1, 0.2], hand: 'up'}, right: {near: [-0.13, 0.17, 0.14], hand: 'flat'}, bend: 7},   // 手先抬到胸前再伸，不会擦到他的脸
    {beat: 'give', at: 0.71, right: {to: t => add(boy.head(t), [-0.035 + 0.014 * Math.sin(t * 7), 0.142, -0.01]), hand: 'flat'}},   // 空出来的手摸摸他的头
  ]);
  return {boy, mum};
};

const camera: CameraKey[] = [
  {beat: 'wait', at: 0, eye: [-0.12, 0.5, 1.72], look: [-0.53, 0.43, 0.02], fov: 26},
  {beat: 'hear', at: 0.1, eye: [-0.16, 0.5, 1.6], look: [-0.5, 0.44, 0.02], fov: 26},
  {beat: 'rise', at: 0, eye: [0.24, 0.68, 2.66], look: [0.12, 0.52, -0.2], fov: 28},
  {beat: 'walk', at: 0.3, eye: [0.24, 0.68, 2.6], look: [0.13, 0.54, -0.05], fov: 28},
  {beat: 'give', at: 0.35, eye: [0.16, 0.66, 2.2], look: [0.16, 0.59, 0.1], fov: 27},
  {beat: 'give', at: 1, eye: [0.13, 0.66, 2.02], look: [0.14, 0.63, 0.1], fov: 27},
];
const light: Light = {sun: sunAt(36, -156), sunColor: [2.35, 1.72, 1.12], zenith: [0.06, 0.066, 0.086], horizon: [0.19, 0.168, 0.152], glow: [0.3, 0.2, 0.12], fog: 0};
const air = {haze: 0, veil: 0, disc: 0, stars: 0};

type Waiting = Path & {boy: Acting; mum: Acting; open(t: number): number};

export const world: World<Waiting> = {
  story: {
    title: '等妈妈回家', description: '男孩守着一杯热饮等人，听见门响，起身把杯子递过去。',
    beats: [{id: 'wait', seconds: 2.4, label: '一个人等着'}, {id: 'hear', seconds: 2, label: '门响了，抬头'}, {id: 'rise', seconds: 2, label: '拿起杯子站起来'}, {id: 'walk', seconds: 1.6, label: '走过去'}, {id: 'give', seconds: 4, label: '递过去，停一停，松手'}],
    words: {}, narration: [],
    sound: {
      layers: [{kind: 'hum', from: ['wait', 0], to: ['give', 1], gain: 0.25}, {kind: 'air', from: ['hear', 0.2], to: ['rise', 0.6], gain: 0.4}],
      hits: [
        {kind: 'knock', at: ['hear', 0], gain: 0.5}, {kind: 'click', at: ['hear', 0.16], gain: 0.4}, {kind: 'slide', at: ['hear', 0.22], gain: 0.25},
        {kind: 'click', at: ['rise', 0.2], gain: 0.25}, {kind: 'thud', at: ['walk', 0.25], gain: 0.16}, {kind: 'thud', at: ['walk', 0.5], gain: 0.16}, {kind: 'thud', at: ['walk', 0.75], gain: 0.16},
        {kind: 'chime', at: ['give', 0.4], gain: 0.3},
      ],
      sprinkles: [{kind: 'ticks', from: ['wait', 0], to: ['hear', 0], perSecond: 2, gain: 0.2}],
      pads: [{from: ['hear', 0.5], to: ['give', 1], notes: [196, 246.9, 293.7], gain: 0.3}, {from: ['give', 0.3], to: ['give', 1], notes: [392, 493.9], gain: 0.16}],
    },
  },
  air,
  look: cinema<Waiting>({grade: {...studio, contrast: 1.1, vignette: 0.26, bloom: 0.12, saturation: 1.04}, air, extras: () => ({focus: (path, t) => {
    const {eye} = path.cameraAt(t);
    const [a, b] = [path.boy.head(t), path.mum.head(t)].map(p => Math.hypot(p[0] - eye[0], p[1] - eye[1], p[2] - eye[2])) as [number, number];
    return {distance: mix(a, (a + b) / 2, ease(path.timeline.when('hear', 0.4), path.timeline.when('rise', 0.2), t)), blur: 0.1};
  }})}),
  createPath: timeline => ({
    timeline, ...act(timeline), lightAt: () => light, cameraAt: (rig => (t: number) => ({up: [0, 1, 0] as V3, ...rig(t)}))(createRig(timeline, camera)),
    open: t => 0.12 * ease(timeline.when('hear', 0.14), timeline.when('hear', 0.24), t) + 0.88 * ease(timeline.when('hear', 0.28), timeline.when('hear', 0.8), t),
  }),
  build(stage) {
    const {three} = stage;
    const at = (p: [number, number][]) => p.map(q => new three.Vector2(...q));
    const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0) => new three.BoxGeometry(w, h, d).translate(x, y, z);
    const uOpen = {value: 0};
    const set = (input: Parameters<typeof createSolids>[1], ...places: [V3, V3?, V3?][]) => {
      const one = createSolids(stage, {...input, count: places.length});
      places.forEach((place, i) => one.place(i, ...place));
      one.commit();
      return one;
    };

    // ---- 屋子：木地板、刷了漆的墙（留出门和窗的洞）、墙裙、窗
    const floor = set({
      geometry: new three.PlaneGeometry(9, 9).rotateX(-Math.PI / 2), color: hex('#80542f'), roughness: 0.5, uniforms: {uOpen}, declare: 'uniform float uOpen;',
      surface: /* glsl */ `{
        float row = floor(vWorld.z/.13), shift = fract(sin(row*12.9898)*43758.5), board = floor(vWorld.x/1.1 + shift);
        float pick = fract(sin(row*7.13 + board*31.7)*9631.7);
        vec4 grain = noiseOn(vWorld*vec3(.5, 1., 6.) + pick*9., n);
        albedo *= (.7 + .5*pick)*(.72 + .55*grain.g);
        vec2 gap = vec2(min(fract(vWorld.x/1.1 + shift), 1. - fract(vWorld.x/1.1 + shift))*1.1, min(fract(vWorld.z/.13), 1. - fract(vWorld.z/.13))*.13);
        albedo *= 1. - .6*smoothstep(.004, .001, min(gap.x, gap.y));
        rough = .42 + .3*grain.b;
        // 门开以后照进来的一片光
        float far = vWorld.z + 1.;
        float lit = smoothstep(-.02, .05, vWorld.x - 1.1 + .44*uOpen + .3*max(far, 0.))*smoothstep(.02 + .06*max(far, 0.), -.03, vWorld.x - 1.12 - .02*far);
        glow += albedo*vec3(1.5, .95, .5)*lit*uOpen*exp(-max(far, 0.)*1.15)*1.6;
      }`,
    }, [[0, 0, 0]]);
    const outline = new three.Shape(at([[-4, 0], [0.68, 0], [0.68, 1.27], [1.12, 1.27], [1.12, 0], [4, 0], [4, 3], [-4, 3]]));
    outline.holes.push(new three.Path(at([[-0.3, 0.7], [0.3, 0.7], [0.3, 1.24], [-0.3, 1.24]])));
    const wall = set({
      geometry: new three.ShapeGeometry(outline), color: hex('#5d7a76'), roughness: 0.92,
      surface: /* glsl */ `{
        vec4 a = noiseOn(vWorld*.7, n);
        albedo *= .84 + .3*a.r;
        n = bumped(n, vWorld*2.2, .004);
        float low = smoothstep(.452, .448, vWorld.y), groove = abs(fract(vWorld.x/.11) - .5)*.11;
        albedo = mix(albedo, vec3(.42, .36, .27)*(.8 + .35*a.g)*(1. - .5*smoothstep(.049, .054, groove)), low);
        rough = mix(rough, .6, low);
      }`,
    }, [[0, 0, -1]]);
    const cream = clay({color: hex('#b8a888'), scale: 3});
    const trims = [
      box(4.68, 0.03, 0.04, -1.66, 0.455, -0.99), box(2.88, 0.03, 0.04, 2.56, 0.455, -0.99), box(4.68, 0.07, 0.03, -1.66, 0.035, -0.99), box(2.88, 0.07, 0.03, 2.56, 0.035, -0.99),   // 墙裙的线脚和踢脚线
      box(0.05, 1.31, 0.14, 0.665, 0.655, -1.03), box(0.05, 1.31, 0.14, 1.135, 0.655, -1.03), box(0.56, 0.06, 0.16, 0.9, 1.3, -1.03),                                                   // 门框
      box(0.04, 0.6, 0.12, -0.31, 0.97, -1.03), box(0.04, 0.6, 0.12, 0.31, 0.97, -1.03), box(0.66, 0.04, 0.12, 0, 1.26, -1.03), box(0.74, 0.035, 0.2, 0, 0.685, -0.99), box(0.018, 0.54, 0.03, 0, 0.97, -1.05), box(0.6, 0.018, 0.03, 0, 1.0, -1.05),   // 窗
    ].map(geometry => set({geometry, ...cream}, [[0, 0, 0]]));
    const dusk = set({
      geometry: new three.PlaneGeometry(1.4, 1.6), color: [0, 0, 0], roughness: 1,
      surface: /* glsl */ `{
        float h = vLocal.y + .45;
        glow += mix(vec3(.62, .27, .16), mix(vec3(.16, .17, .3), vec3(.03, .05, .13), smoothstep(.35, 1., h)), smoothstep(.02, .42, h))*1.1;
        float roof = .1 + .06*step(.5, fract(vLocal.x*2.3)) + .05*step(.62, fract(vLocal.x*3.7 + .3));
        vec2 cell = floor(vec2(vLocal.x*26., vLocal.y*30.)), spot = fract(vec2(vLocal.x*26., vLocal.y*30.)) - .5;
        glow = mix(glow, vec3(.02, .022, .045) + vec3(1.2, .66, .25)*step(.8, fract(sin(dot(cell, vec2(12.98, 78.2)))*43758.5))*step(max(abs(spot.x)*1.3, abs(spot.y)), .3), step(h, roof));
      }`,
    }, [[-0.1, 1.05, -1.5]]);
    // 门外的走廊，亮着一盏灯
    const hall = set({geometry: new three.PlaneGeometry(1.6, 2.2), color: hex('#8a5a32'), roughness: 0.9, surface: '{ vec2 p = vLocal.xy - vec2(.02, .12); albedo *= .8 + .3*step(.5, fract(vLocal.x/.08)); glow += vec3(1., .5, .17)*(.05 + .95*exp(-5.*dot(p, p))); }'}, [[1.02, 1.1, -2.1]]);
    const door = set({
      geometry: box(0.44, 1.26, 0.035, -0.22, 0.635), ...wood({color: hex('#6f3f24'), scale: 2.4, along: 'y'}),
      surface: `${wood({color: hex('#6f3f24'), scale: 2.4, along: 'y'}).surface}{ vec2 p = abs(vec2(vLocal.x + .22, abs(vLocal.y - .64) - .3)) - vec2(.13, .22); float edge = max(p.x, p.y); albedo *= 1. - .45*smoothstep(.012, .0, abs(edge)); }`,
    }, [[1.12, 0, -1]]);
    const knob = set({geometry: new three.SphereGeometry(0.024, 32, 24), color: hex('#c9a04a'), roughness: 0.25, metal: 1}, [[0, 0, 0]]);

    // ---- 家具：圆桌、凳子、吊灯、地毯、窗台上的小盆栽、挂钟
    const [oak, dark] = [wood({color: hex('#9c6a3c'), scale: 3}), wood({color: hex('#6a4326'), scale: 6, along: 'y'})];
    const board = set({geometry: new three.LatheGeometry(at([[0, 0], [0.18, 0], [0.19, 0.004], [0.194, 0.013], [0.19, 0.022], [0.18, 0.026], [0, 0.026]]), 128), ...oak}, [[TABLE[0], TABLE[1] - 0.026, TABLE[2]]]);
    const post = set({geometry: new three.LatheGeometry(at([[0, 0], [0.12, 0], [0.12, 0.012], [0.05, 0.03], [0.022, 0.06], [0.018, 0.14], [0.026, 0.2], [0.018, 0.24], [0.05, 0.275], [0, 0.275]]), 64), ...dark}, [[TABLE[0], 0, TABLE[2]]]);
    const stool = set({geometry: new three.LatheGeometry(at([[0, 0], [0.066, 0], [0.07, 0.006], [0.078, SEAT[1] - 0.03], [0.09, SEAT[1] - 0.02], [0.092, SEAT[1] - 0.006], [0.084, SEAT[1]], [0, SEAT[1]]]), 64), ...wood({color: hex('#8a5a34'), scale: 5})}, [[SEAT[0], 0, SEAT[2]]]);
    const rug = set({
      geometry: new three.CylinderGeometry(0.62, 0.62, 0.008, 128).translate(0, 0.004, 0), color: hex('#8f4a34'), roughness: 1,
      surface: /* glsl */ `{
        float r = length(vLocal.xz), a = atan(vLocal.z, vLocal.x), ring = floor(r/.03);
        vec3 band = mod(ring, 7.) < 1. ? vec3(.5, .42, .3) : mod(ring, 7.) < 3. ? vec3(.12, .2, .2) : mod(ring, 7.) < 4. ? vec3(.5, .42, .3) : albedo;
        albedo = band*(.75 + .4*noiseOn(vLocal*6., n).b)*(.7 + .45*abs(sin(a*floor(r*160.) + ring)));
        albedo *= 1. - .35*smoothstep(.35, .5, abs(fract(r/.03) - .5));
      }`,
    }, [[0.16, 0, 0.12]]);
    const shade = set({
      geometry: new three.LatheGeometry(at([[0.018, 0.11], [0.05, 0.1], [0.12, 0.03], [0.15, 0], [0.146, 0], [0.116, 0.026], [0.046, 0.094], [0.016, 0.104]]), 96), color: hex('#b5502c'), roughness: 0.45, thin: true,
      surface: 'float inside = step(.5, dot(n, normalize(vec3(-vLocal.x, -.15, -vLocal.z)))); glow += inside*vec3(1.5, .85, .4)*(.5 + .8*smoothstep(.0, .1, vLocal.y));',
    }, [[-0.66, 1.02, 0.02]]);
    const cord = set({geometry: new three.CylinderGeometry(0.003, 0.003, 1.6, 8).translate(0, 0.8, 0), color: hex('#201a16')}, [[-0.66, 1.12, 0.02]]);
    const bulb = set({geometry: new three.SphereGeometry(0.03, 32, 24), color: [0, 0, 0], surface: 'glow += vec3(3., 1.9, 1.);'}, [[-0.66, 1.05, 0.02]]);
    const pot = set({geometry: new three.LatheGeometry(at([[0, 0], [0.03, 0], [0.04, 0.05], [0.044, 0.055], [0.04, 0.06], [0.034, 0.055], [0, 0.05]]), 48), ...clay({color: hex('#b5603a'), scale: 8})}, [[-0.17, 0.703, -0.96]]);
    const leaves = set({geometry: new three.SphereGeometry(0.022, 20, 14).scale(0.55, 1.9, 0.4).translate(0, 0.036, 0), ...clay({color: hex('#4d7a3a'), scale: 8})},
      ...Array.from({length: 13}, (_, i): [V3, V3, V3] => [[-0.17, 0.75, -0.96], [1, 0.8 + 0.35 * Math.sin(i * 5), 1], [0.25 + 0.75 * ((i * 0.37) % 1), i * 2.4, 0]]));
    const clock = set({
      geometry: new three.CylinderGeometry(0.1, 0.1, 0.03, 96).rotateX(Math.PI / 2), color: hex('#e2d6bd'), roughness: 0.5,
      surface: /* glsl */ `{
        vec2 p = vLocal.xy; float r = length(p), a = atan(p.x, p.y), front = step(.5, n.z);
        albedo = mix(vec3(.1, .05, .03), albedo, front*smoothstep(.087, .085, r));
        float tick = min(abs(fract(a/6.28318*12. + .5) - .5)/12.*6.28318*r, 1.);
        albedo *= 1. - .8*front*step(tick, .0035)*step(.064, r)*step(r, .078);
        #define HAND(angle, size, wide) (step(abs(dot(p, vec2(cos(angle), -sin(angle)))), wide)*step(0., dot(p, vec2(sin(angle), cos(angle))))*step(r, size))
        albedo *= 1. - .85*front*max(HAND(3.45, .042, .0042), HAND(5.3 + uTime*.02, .064, .003));
      }`,
    }, [[-1.12, 0.79, -0.98]]);

    // ---- 杯子和里面的热饮
    const cup = createSolids(stage, {geometry: new three.LatheGeometry(new three.SplineCurve(at([[0, 0.005], [0.025, 0], [0.035, 0.005], [0.04, 0.025], [0.042, 0.086], [0.0415, 0.09], [0.0385, 0.086], [0.036, 0.028], [0, 0.015]])).getPoints(80), 64), ...lacquer({color: hex('#1f4f86'), scale: 9})});
    const milk = createSolids(stage, {geometry: new three.CircleGeometry(0.0378, 48).rotateX(-Math.PI / 2).translate(0, 0.075, 0), color: hex('#8a5430'), roughness: 0.25});
    for (const one of [cup, milk]) one.mesh.matrixAutoUpdate = false;

    const [boy, mum] = [createActor(stage, BOY), createActor(stage, MUM)];
    const solid = [board, post, stool, door, knob, pot, leaves, clock, cup, ...trims, ...boy.parts, ...mum.parts];
    const lit = [...solid, floor, wall, rug, milk];
    const parts = [...lit, hall, dusk, shade, cord, bulb];   // 自己发亮的不收影子，也不投影子
    const shadow = createShadow(stage, solid, {center: [-0.2, 0.45, -0.3], reach: 2.2, size: 2048, soft: 0.1});
    shadow.cover(...lit);
    return {
      objects: [shadow.mesh, boy.group, mum.group, ...parts.map(one => one.mesh).filter(mesh => !mesh.parent)],
      update(path, t) {
        boy.pose(path.boy(t));
        mum.pose(path.mum(t));
        carry(stage, 'cup', CUP, [[boy, path.boy], [mum, path.mum]])(t, cup.mesh.matrix);
        milk.mesh.matrix.copy(cup.mesh.matrix);
        const swing = path.open(t) * 1.75;
        uOpen.value = path.open(t);
        door.place(0, [1.12, 0, -1], [1, 1, 1], [0, swing, 0]);
        knob.place(0, [1.12 - 0.39 * Math.cos(swing) + 0.035 * Math.sin(swing), 0.6, -1 + 0.39 * Math.sin(swing) + 0.035 * Math.cos(swing)]);
        for (const one of [door, knob]) one.commit();
        shadow.refresh();
      },
      dispose() { for (const part of [...parts.filter(one => 'place' in one), boy, mum, shadow]) part.dispose(); },
    };
  },
};
