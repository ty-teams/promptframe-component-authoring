/**
 * 旧画面折成一样东西，落进新场景：雪夜里亮着窗的小屋，折成一只纸船，漂进天快亮的水面。
 *
 * 什么题目用它：带着一样东西离开、出发、告别；或者把一大段收成一件小东西，交给下一段。
 * 接缝在哪：没有切换。整个旧场景从头就是一张纸，开头正好盖满画面，新场景一直在它背后；镜头一退，纸边就露出来。
 *   眼睛一直有东西可跟：窗子画在纸的正中间，屋顶两条斜边就压在折线上，所以折完以后小屋正好是船帆，窗还亮着。
 * 亮点各管各的，只要其中一样就拿那一段：
 *   一整个场景变成一张纸  paperness：先还是活的画面，边走边显出纸的纹理和厚度
 *   折起来               WHEN 和 stage/boat.ts：不接旧场景，拿一张信、一张地图来折也行
 *   窗还亮着             LAMP：旧场景里最要紧的那点光，折完还看得见
 * 换成别的：旧场景改 build 里 old 那一段，要紧的东西放在画面正中稍往下，折完还看得见；落进哪里改新场景那一段和 dawn；
 *   折成别的东西改 boat.ts，再对着 WHEN 改每一折的时刻。
 */
import {cinema, studio} from '../../stage/cinema';
import {press} from '../../stage/crease';
import {createSky} from '../../stage/sky';
import {curve, curve3, ease, hex, mix, seededRandom, softEase, type V3} from '../../stage/maths';
import {createPaper} from '../../stage/paper';
import {createPicture} from '../../stage/picture';
import {createShadow, createSolids} from '../../stage/solids';
import {createText} from '../../stage/text';
import {createRig, follow, sunAt, type Timeline} from '../../stage/timeline';
import type {AirSettings, CameraKey, CameraPose, Light, Path, World} from '../../stage/types';
import {createWater} from '../../stage/water';
import {createBoat, LINES, STEPS, TALL} from './boat';

type FoldPath = Path & {lightAt(t: number): Light; /** 每一折到几成 */ foldAt(t: number): number[]; /** 画面有几成变成了纸 */ paperness(t: number): number; /** 纸在哪、怎么转 */ paperAt(t: number): {at: V3; turn: V3}; /** 落水的那一刻 */ landing: number};

const FOV = 36;
/** 开头画面有多高（世界单位），和镜头站多远才正好看满 */
const FRAME = 1.125;
const FULL = FRAME / 2 / Math.tan((FOV * Math.PI) / 360);
const HOVER = 1.75;

/** 每一折从 fold 这段的几分之几开始，到几分之几做完，顺序见 boat.ts 的 STEPS。前几折互相交叠，手才不停；最后一下拉开，留到落下的时候 */
const WHEN: [number, number][] = [[0.02, 0.34], [0.28, 0.45], [0.34, 0.52], [0.48, 0.62], [0.57, 0.67], [0.67, 0.77], [0.755, 0.835], [0.815, 0.9], [0.915, 1.09]];

/** 机位跟着纸走。头两行一样，先让人看清旧画面；折的时候站得近，纸一直占着大半个画面 */
const camera: CameraKey[] = [
  {beat: 'home', at: 0, eye: [0, 0, FULL], look: [0, 0, 0], fov: FOV},
  {beat: 'home', at: 0.75, eye: [0, 0, FULL], look: [0, 0, 0], fov: FOV},
  {beat: 'fold', at: 0.14, eye: [0.1, 0, 2.05], look: [0, -0.04, 0], fov: FOV},
  {beat: 'fold', at: 0.42, eye: [0.25, 0.05, 2.15], look: [0, -0.09, 0], fov: FOV},
  {beat: 'fold', at: 0.72, eye: [0.2, 0.4, 1.9], look: [0, 0, 0], fov: FOV},
  {beat: 'fold', at: 1, eye: [0.1, 0.75, 2.3], look: [0, 0, 0], fov: FOV},
  {beat: 'drop', at: 1, eye: [-0.2, 1.05, 2.9], look: [0, 0.12, 0], fov: FOV},
  {beat: 'water', at: 1, eye: [-0.7, 0.95, 4], look: [0.1, 0.36, 0], fov: FOV},
];
const dawn: Light = {sun: sunAt(10, 48), sunColor: [3.6, 2.3, 1.5], zenith: [0.04, 0.1, 0.25], horizon: [0.46, 0.33, 0.38], glow: [1.7, 0.8, 0.4], fog: 0.005};
const air: AirSettings = {haze: 0.004, veil: 0.5, disc: 0, stars: 0.1};

// ---------------------------------------------------------------- 旧场景的尺寸：纸宽正好是 10
const PEAK = 2.6; // 屋顶尖。镜头正对着它，它就落在纸的正中间
const night: Light = {sun: sunAt(40, -145), sunColor: [0.34, 0.44, 0.78], zenith: [0.01, 0.02, 0.055], horizon: [0.045, 0.075, 0.16], glow: [0.02, 0.03, 0.06], fog: 0.012};
const homePose = (t: number): CameraPose => ({eye: [0, PEAK, 13 - t * 0.09], look: [0, PEAK, 0], up: [0, 1, 0], fov: (360 / Math.PI) * Math.atan((5 * TALL) / 13)});
const LAMP: V3 = [5.4, 2.5, 0.75];
/** 松树：[脚下的位置, 高] */
const PINES: [V3, number][] = [
  [[-3.5, 0, -1.2], 4.6], [[-4.9, -0.1, 0.8], 5.6], [[3.7, 0, -1.6], 4.2], [[4.8, -0.1, 0.5], 6], [[2.6, 0.1, -4], 3.6], [[-2.4, 0.1, -4.6], 3.9],
  [[-6, 0.1, -5], 5], [[6.1, 0.1, -5.4], 5.2], [[0.9, 0.2, -8], 4.2], [[-4.4, 0.2, -9], 4.6], [[4.2, 0.2, -9.5], 4.4],
];

const createPath = (timeline: Timeline): FoldPath => {
  const {when} = timeline;
  const landing = when('water', 0);
  const steps = WHEN.map(([from, to]) => [when('fold', from), when('fold', to)] as const);
  const leave = when('drop', 0.05);
  // 前后左右各转多少。中间转过去，是为了让人看见纸撑开成了立体的
  const turn = curve3(
    [when('home', 0.75), when('fold', 0.17), when('fold', 0.36), when('fold', 0.55), when('fold', 0.76), when('fold', 0.84), when('drop', 0.1), landing],
    [[0, 0, 0], [0.34, 0.2, 0.03], [-0.02, -0.12, -0.02], [-0.04, -0.2, -0.02], [0.05, 0.95, 0.03], [0.06, 1, 0.02], [0.1, -0.1, 0], [0, -0.42, 0]],
  );
  const drop = curve([leave, mix(leave, landing, 0.55), landing], [HOVER, HOVER * 0.5, 0]);
  const paperAt = (t: number) => {
    const after = Math.max(0, t - landing);
    const settled = 1 - Math.exp(-after * 1.5);
    const dip = -0.07 * Math.exp(-after * 2.2) * Math.sin(after * 6.5); // 落下来往水里一沉，再浮上来，越晃越小
    const loose = ease(when('fold', 0.05), when('fold', 0.3), t) * (1 - ease(when('drop', 0.4), landing, t));
    const at: V3 = [
      0.05 * loose * Math.sin(t * 1.7) + after * 0.05 * settled,
      drop(t) + 0.03 * loose * Math.sin(t * 2.3) + dip + settled * 0.012 * Math.sin(t * 1.9),
      0,
    ];
    const [x, y, z] = turn(t);
    const rock = Math.exp(-after * 1.4) * Math.min(1, after * 6);
    return {at, turn: [x + 0.09 * rock * Math.sin(after * 6.1) + settled * 0.02 * Math.sin(t * 1.6), y + 0.05 * settled * after, z + 0.06 * rock * Math.cos(after * 5.2) + settled * 0.03 * Math.sin(t * 1.25 + 1)] as V3};
  };
  return {
    timeline, landing, paperAt, paperness: t => ease(when('home', 0.55), when('fold', 0.14), t),
    // 正式折之前，先出现一道极轻的折痕
    foldAt: t => steps.map(([from, to], i) => i ? press(from, to, t) : mix(0.03 * ease(when('home', 0.6), when('home', 1), t), 1, press(from, to, t))),
    cameraAt: follow(timeline, createRig(timeline, camera), t => paperAt(t).at),
    lightAt: () => dawn, subjectAt: t => paperAt(t).at,
  };
};

export const world: World<FoldPath> = {
  story: {
    title: '折成纸船', description: '雪夜的小屋折成一只纸船，落进天快亮的水面，窗还亮着。',
    beats: [
      {id: 'home', seconds: 1.4, label: '雪夜，阁楼的窗亮着'},
      {id: 'fold', seconds: 5, label: '整个画面折起来'},
      {id: 'drop', seconds: 0.9, label: '成了船，落下去'},
      {id: 'water', seconds: 2.7, label: '漂在水上，窗还亮着'},
    ],
    words: {
      letter: '见信如面：\n　　山里下雪了，一连下了三天，\n屋后的松树都白了头。阁楼的灯\n我每晚都点着，你从山口回来，\n远远就能看见。\n　　你走的那年，门口的小松树\n才到我的腰，如今已经高过屋檐。\n邻居家的狗还记得你，听见脚步\n声就跑到路口张望。\n　　天亮以后，我就把这封信折成\n一只船，放进河里。水往你那边\n流，你看见窗还亮着，就是我在\n家里等你。\n　　　　　　　　　雪夜，于阁楼',
    },
    narration: [],
    sound: {
      layers: [{kind: 'wind', from: ['home', 0], to: ['fold', 0.5], gain: 0.7}, {kind: 'waves', from: ['fold', 0.75], to: ['water', 1], gain: 1.1}],
      hits: [
        // 每一折两下：翻过去沙的一声，压到底闷的一下。越小的折越轻
        ...WHEN.flatMap(([from, to], i) => ([['fold', 0.3, 1], ['crease', 0.68, 0.8]] as const).map(([kind, at, gain]) => ({kind, at: ['fold', mix(from, to, at)] as const, gain: gain * [1, 0.75, 0.75, 0.5, 0.3, 0.6, 0.55, 0.5, 0.7][i]!}))),
        {kind: 'whoosh', at: ['drop', 0.45], gain: 0.35},
        {kind: 'splash', at: ['water', 0], gain: 0.6}, {kind: 'drop', at: ['water', 0.03], gain: 1},
      ],
      sprinkles: [{kind: 'bubbles', from: ['water', 0.05], to: ['water', 0.5], perSecond: 5, gain: 0.4}],
      pads: [{from: ['home', 0], to: ['water', 1], notes: [146.83, 220, 293.66], gain: 0.6}],
    },
  },
  air, createPath,
  look: cinema({grade: {...studio, bloom: 0.1, shutter: 0.15, saturation: 1.12, contrast: 1.12}, air}),

  build(stage) {
    const {three} = stage;
    const random = seededRandom(stage.seed);
    // ------------------------------------------------------------ 旧场景：拍成一张画，它就是那张纸的正面
    const old = createPicture(stage, {haze: 0.012, veil: 0, disc: 0, stars: 0.7});
    const oldSky = createSky(three, stage.noise, old.stage.air);
    const spill = `vec3 lamp(vec3 p){ vec3 d = (p - vec3(0., .1, 2.6))*vec3(.62, 1., .5); return vec3(1., .46, .15)*exp(-dot(d, d))*smoothstep(-.2, 1.2, p.z); }`;
    const snowy = 'vec4 g = noiseOn(vWorld*.13, n); albedo *= .82 + .3*g.r; n = bumped(n, vWorld*.13, .14); glow = lamp(vWorld)*albedo*.8;';
    const ground = createSolids(old.stage, {geometry: new three.SphereGeometry(1, 160, 80), count: 3, color: [0.62, 0.68, 0.8], roughness: 0.9, declare: spill, surface: snowy});
    ground.place(0, [0, -60, -8], [90, 60.2, 60]);
    ground.place(1, [-13, -6, -34], [22, 12, 12]);
    ground.place(2, [16, -6, -40], [26, 14.5, 12]);
    const wall = new three.ExtrudeGeometry(new three.Shape([[-1.32, -0.6], [1.32, -0.6], [1.32, PEAK - 1.7], [0, PEAK - 0.36], [-1.32, PEAK - 1.7]].map(([x, y]) => new three.Vector2(x, y))), {depth: 3, bevelEnabled: false}).translate(0, 0, -3.2);
    const house = createSolids(old.stage, {
      geometry: wall, color: [0.17, 0.075, 0.045], roughness: 0.85,
      surface: `float row = vWorld.y/.17; vec4 g = noiseOn(vec3(vWorld.x*.12, floor(row)*.37, vWorld.z*.1), vec3(0., 0., 1.));
        albedo *= (.6 + .8*g.g)*mix(1., .35, stripe(row, .1));`,
    });
    /** 屋顶两边各一块木板、一层雪。雪的外沿就在 45 度线上，那也是纸的折线 */
    const roof = createSolids(old.stage, {geometry: new three.BoxGeometry(1, 1, 1, 24, 1, 24), count: 4, pick: i => [i % 2, 0, 0, 0], color: [1, 1, 1], roughness: 0.8, surface: 'albedo = mix(vec3(.09, .045, .03), vec3(.7, .76, .88), vPick.x); n = bumped(n, vWorld*.3, .05*vPick.x);'});
    for (const side of [-1, 1]) {
      const deep = (d: number): V3 => [side * (1.24 - d) * Math.SQRT1_2, PEAK - (1.24 + d) * Math.SQRT1_2, -1.4]; // 从雪的外沿往里多深
      roof.place(side + 1, deep(0.21), [2.48, 0.1, 3.7], [0, 0, side * -Math.PI / 4]);
      roof.place(side + 2, deep(0.08), [2.48, 0.16, 3.8], [0, 0, side * -Math.PI / 4]);
    }
    /** 阁楼的窗，和窗里挥手的人 */
    const pane = createSolids(old.stage, {
      geometry: new three.BoxGeometry(0.74, 0.8, 0.08), count: 1, color: [0.6, 0.6, 0.62], roughness: 0.7,
      declare: `float seg(vec2 p, vec2 a, vec2 b){ vec2 d = b - a; return length(p - a - d*clamp(dot(p - a, d)/dot(d, d), 0., 1.)); }`,
      surface: `vec2 q = vLocal.xy; float edge = max(abs(q.x)/.37, abs(q.y)/.4);
        float wave = sin(uTime*5.)*.35, soft = .02;
        vec2 elbow = vec2(.2, -.13), hand = elbow + .2*vec2(sin(wave), cos(wave));
        float who = min(length((q - vec2(-.03, .02))*vec2(1.1, 1.)) - .08, max(length((q - vec2(-.03, -.4))*vec2(1.15, .72)) - .2, q.y + .1));
        who = min(who, min(min(seg(q, vec2(.07, -.17), elbow), seg(q, elbow, hand)) - .022, length(q - hand) - .036));
        float bars = min(abs(q.x), abs(q.y - .1));
        vec3 light = vec3(${LAMP.join()})*(1.1 - 1.1*length(q - vec2(-.1, .16)))*(.95 + .05*sin(uTime*9.)*sin(uTime*5.3));
        glow = light*mix(.1, 1., smoothstep(0., soft, who))*smoothstep(.012, .02, bars)*step(edge, .86)*step(.5, n.z);
        albedo *= step(.86, edge);`,
    });
    pane.place(0, [0, PEAK - 1.12, -0.15]);
    const door = createSolids(old.stage, {geometry: new three.BoxGeometry(1, 1, 1), count: 3, pick: i => [i, 0, 0, 0], color: [0.05, 0.07, 0.09], roughness: 0.6, surface: 'albedo = vPick.x < .5 ? albedo*mix(1., .5, stripe(vLocal.x*5., .12)) : vec3(.7, .76, .88);'});
    door.place(0, [0, 0.42, -0.18], [0.6, 1.1, 0.08]);
    door.place(1, [0, 1.02, -0.02], [0.86, 0.07, 0.4]);
    door.place(2, [0, PEAK - 1.55, -0.1], [0.86, 0.06, 0.24]);
    const tier: [number, number][] = [[0, 0], [0.06, 0], [0.06, 0.12], [0.3, 0.1], [0.14, 0.38], [0.24, 0.36], [0.1, 0.62], [0.17, 0.6], [0, 1]];
    const pines = createSolids(old.stage, {
      geometry: new three.LatheGeometry(tier.map(([x, y]) => new three.Vector2(x, y)), 40), count: PINES.length, color: [0.018, 0.045, 0.04], roughness: 0.95,
      surface: 'vec4 g = noiseOn(vWorld*.7, n); n = bumped(n, vWorld*.7, .16); albedo = mix(albedo*(.6 + g.g), vec3(.6, .67, .8), smoothstep(.28, .5, n.y + (g.r - .5)*.7));',
    });
    PINES.forEach(([at, tall], i) => pines.place(i, at, [tall * 0.8, tall, tall * 0.8], [0, i, 0]));
    const flakes = createSolids(old.stage, {geometry: new three.IcosahedronGeometry(0.024, 1), count: 520, color: [0.8, 0.85, 0.95], roughness: 1, surface: 'glow = vec3(.05, .065, .1) + vec3(.5, .24, .08)*exp(-dot(vWorld.xy - vec2(0., 1.5), vWorld.xy - vec2(0., 1.5))*.6);'});
    const drift = Array.from({length: 520}, () => [(random() - 0.5) * 13, random() * 13, random() * 9 - 2, 0.7 + random() * 0.8, random() * 9] as const);
    const moonlight = createShadow(old.stage, [house, roof, pines, door], {center: [0, 1.5, -1], reach: 9, soft: 0.04});
    moonlight.cover(ground, house, roof, pines, door);
    old.add(moonlight.mesh, oldSky.mesh, ground.mesh, house.mesh, roof.mesh, pane.mesh, door.mesh, pines.mesh, flakes.mesh);

    // ------------------------------------------------------------ 纸：正面是那张画，背面是一封信
    const letter = createPicture(stage);
    const sheet = new three.Mesh(new three.PlaneGeometry(1.2, 1.4), new three.MeshBasicMaterial({color: new three.Color(...hex('#e9dcc2'))}));
    const writing = createText(three, {text: stage.words.letter!, size: 50, lineHeight: 1.6, family: 'serif', weight: 500, color: hex('#2c3a5a'), fit: 800, sharp: 1.4});
    writing.mesh.scale.setScalar(0.001);
    writing.mesh.position.set(-0.38, 0.527, 0.001);
    letter.add(sheet, writing.mesh);
    letter.resize(1100, 1100 * TALL);
    const inside = {uInside: {value: new three.Vector4()}, uGleam: {value: new three.Vector2()}};
    const boat = createBoat(three);
    const paper = createPaper(stage, old.texture, {
      geometry: boat.geometry, size: [1, TALL], folds: LINES, back: letter.texture, through: 0.1, reach: 1.7, lamp: [-0.45, 0.2, 0.87], uniforms: inside,
      declare: 'uniform vec4 uInside; uniform vec2 uGleam;',
      surface: /* glsl */ `
        vec2 window = (at - vec2(.5, .413))*vec2(1., 1.2); if (front) glow += vec3(1.6, .75, .24)*uGleam.x*exp(-dot(window, window)*500.);
        float near = distance(vWorld, uInside.xyz)/uGleam.y;   // 小屋折进里面的那一会儿，窗里的灯隔着纸透出来
        glow += vec3(1., .42, .13)*uInside.w*(front ? .2 : 1.)*(.7*exp(-near*near*45.) + 1.5*exp(-near*near*260.));`,
    });

    // ------------------------------------------------------------ 新场景：天快亮的水面。远处那些灯火，也是别人折的船
    const sky = createSky(three, stage.noise, stage.air);
    const ring = {uBoat: {value: new three.Vector4()}};
    const water = createWater(stage, {
      deep: hex('#0b2230'), shallow: hex('#1d4a52'), uniforms: ring, declare: 'uniform vec4 uBoat;',
      shape: 'open = .06; near *= .7; sparkle = .2;',
      // 落水那一下荡开三圈，之后船每晃一下再轻轻推出一圈
      ripple: /* glsl */ `
        vec2 off = p - uBoat.xy; float r = length(off*vec2(.8, 1.15)), size = uBoat.w;
        for (int i = 0; i < 5; i++) {
          float age = uBoat.z - float(i)*(i < 3 ? .16 : .75);
          if (age < 0.) continue;
          float x = (r - size*.3 - age*.85)/(.09 + age*.05);
          slope += off/max(r, .05)*x*exp(-x*x)*(i < 3 ? .42 : .12)*exp(-age*.9);
        }`,
    });
    const shore = createSolids(stage, {geometry: new three.SphereGeometry(1, 64, 32), count: 4, color: [0.02, 0.03, 0.04], roughness: 1});
    ([[[-70, -5, -150], [70, 17, 20]], [[60, -5, -170], [80, 14, 20]], [[10, -5, -210], [90, 24, 20]], [[150, -5, -150], [60, 20, 20]]] as [V3, V3][]).forEach(([at, size], i) => shore.place(i, at, size));
    const same = createBoat(three);
    same.fold(STEPS.map(() => 1));
    same.geometry.translate(0, 0.25, 0);
    const COUNT = 14;
    const others = createSolids(stage, {
      geometry: same.geometry, count: COUNT, color: hex('#8d8596'), thin: true, through: [0.42, 0.3, 0.18], uniforms: {uPicture: {value: old.texture}}, declare: 'uniform sampler2D uPicture;', roughness: 0.9,
      surface: `vec3 seen = textureLod(uPicture, vSheet, gl_FrontFacing ? 2. : 5.).rgb; vec2 window = (vSheet - vec2(.5, .413))*vec2(1., 1.2);
        if (gl_FrontFacing) { albedo = seen/(.3 + seen); glow = seen*.75 + vec3(11., 5.2, 1.7)*exp(-dot(window, window)*500.); through *= .12; } else glow = seen*.25;`,
    });
    const spots = Array.from({length: COUNT}, (_, i): V3 => [(i % 2 ? 1 : -1) * (1.5 + random() * (2 + i * 0.7)), 0, -5 - i * 0.9 - random() * 1.5]);

    const lamp = new three.Vector3();
    let [full, near] = [2, 2]; // 盖满画面时纸有多宽；折的时候缩到多宽，左右才都看得见
    const parts = [old, oldSky, ground, house, roof, pane, door, pines, flakes, moonlight, letter, writing, paper, sky, water, shore, others];

    return {
      objects: [old.mesh, letter.mesh, ...paper.objects, sky.mesh, water.mesh, shore.mesh, others.mesh],
      update(path, t) {
        // 旧场景一直在演，折成船以后也不停
        drift.forEach(([x, y, z, speed, phase], i) => flakes.place(i, [x + 0.25 * Math.sin(t * 0.9 + phase), (((y - t * speed) % 13) + 13) % 13 - 3, z]));
        flakes.commit();
        moonlight.refresh();
        old.shoot(homePose(t), night, t);

        letter.shoot({eye: [0, 0, 0.6 * TALL], look: [0, 0, 0], up: [0, 1, 0], fov: (360 / Math.PI) * Math.atan(1 / 1.2)}, night, t); // 从这么远看，信纸正好占满

        const {when} = path.timeline;
        const steps = path.foldAt(t);
        const {at, turn} = path.paperAt(t);
        const size = mix(full, near, ease(when('home', 0.6), when('fold', 0.14), t) * (1 - ease(when('fold', 0.7), when('drop', 0.5), t)));
        boat.fold(steps, 0.32 * path.paperness(t) * (1 - ease(when('fold', 0.2), when('fold', 0.45), t)));
        boat.geometry.translate(0, mix(0.04, 0.25, steps[0]!), 0); // 对折以后重心下移，抬上来，画面里才不会往下掉
        const spot: V3 = [at[0], at[1] - 0.035 * size * softEase(path.landing - 0.3, path.landing, t), at[2]];
        paper.put(spot, size, turn);
        paper.shape({folds: [...steps.slice(0, 5), steps[4]!], paper: path.paperness(t)});
        lamp.set(...boat.spot([0, -0.1])).applyMatrix4(paper.matrix);
        inside.uGleam.value.set(0.5 * steps[8]!, size);
        inside.uInside.value.set(lamp.x, lamp.y, lamp.z, 1.3 * steps[5]!);
        ring.uBoat.value.set(at[0], at[2], t - path.landing, size);
        spots.forEach(([x, , z], i) => others.place(i, [x * full + t * 0.03, -0.025 * full + 0.012 * Math.sin(t * 1.7 + i), z * full], [full * 0.7, full * 0.7, full * 0.7], [0.02 * Math.sin(t * 1.5 + i), (i * 0.7) % 1.2 - 0.6, 0.035 * Math.sin(t * 1.2 + i * 2)]));
        others.commit();
      },
      resize(width, height) {
        full = Math.max((FRAME * width) / height, FRAME / 1.1) * 1.015; // 纸正好盖满开头的画面：横屏按宽，竖屏按高
        near = Math.min(full, (1.28 * width) / height);
        const pixels = Math.min((height * full) / FRAME, 2200); // 开头和画面一样清楚；出 4K 时不再往上加，省显存
        old.resize(Math.round(pixels), Math.round(pixels * TALL));
        water.setSize(width, height);
      },
      dispose() { for (const part of parts) part.dispose(); },
    };
  },
};
