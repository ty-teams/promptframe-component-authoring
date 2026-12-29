/**
 * 旧画面变成新场景里的一件东西：傍晚的风车，往后退，原来是夜里老街上放的一场露天电影，一街的人坐在底下看。
 *
 * 什么题目用它：从一件事讲到它所在的世界：数据和看数据的人，作品和展厅，消息和手机。旧画面和看它的人没有关系就别用。
 * 没有切换的那一刻。幕布从头就在世界里，开头镜头正好站在它占满画面的位置，之后只是往后退。
 * 亮点各管各的，只要其中一样就拿那一段：
 *   画面变成一块幕布   createPicture 把旧场景拍成画，贴在 cloth 上；FULL 算出镜头站多远正好占满。换成海报、车窗、手机屏都行
 *   幕布照亮一街       lampsAt 的第一盏灯就在幕布上，前排的人只剩一圈亮边，后排看得见肩膀
 *   看电影的人         AUDIENCE：坐哪、多高、穿什么、看到一半做什么
 *   老街               createStreet：房子、树、灯串，HOMES 一行一座
 */
import type * as THREE from 'three';
import {createActing, createActor, wool, type ActorKey, type ActorLook} from '../../stage/actor';
import {cinema, studio} from '../../stage/cinema';
import {createFloor} from '../../stage/floor';
import {add, clamp01, curve, ease, hex, seededRandom, softEase, type V3} from '../../stage/maths';
import {createPicture} from '../../stage/picture';
import {createSky} from '../../stage/sky';
import {createShadow, createSolids, type Solids} from '../../stage/solids';
import {clay, wood} from '../../stage/surfaces';
import {sunAt} from '../../stage/timeline';
import type {AirSettings, CameraPose, Lamp, Light, Path, Stage, World} from '../../stage/types';
import {createWorkshop, skins} from '../../stage/workshop';

/** 幕布的高和中心，单位是米。宽度跟着画面比例走，所以横屏竖屏开头都正好占满 */
type Along = (far: number) => number;
const HEIGHT = 4, SCREEN: V3 = [0, 3.2, 0], FOV = 38;
const FULL = (HEIGHT / 2 / Math.tan((FOV * Math.PI) / 360)) * 0.995;
/** 一口气往后退：几秒退到位，起步快、收得慢，到了还顺着漂一点（每秒几米）。一段一段退会一顿一顿的 */
const PULL = {seconds: 3.9, drift: 0.11};
/** 退到离幕布多远的时候，机位在哪、看着哪（相对幕布中心）。看的地方比身子晚一点跟上 */
const away = [FULL, 10, 16.2], [eyeX, eyeY, lookX, lookY] = [[0, -0.7, -2.6], [0, -0.5, -0.75], [0, 0.05, 0.7], [0, -0.35, -0.6]].map(row => curve(away, row)) as [Along, Along, Along, Along];
/** 看电影的人：[凳子在哪（x、z）, 长相, 看到一半做什么] */
const cloth = (color: string) => wool({color: hex(color), scale: 3});
const AUDIENCE: {at: [number, number]; look: ActorLook; then?: Omit<ActorKey, 'beat' | 'at'>}[] = [
  {at: [-2.6, 5], look: {height: 1.68, heads: 5.6, top: cloth('#4a5a78')}}, {at: [-1.75, 5.2], look: {height: 1.58, heads: 5.4, hair: 'bun', wear: 'skirt', top: cloth('#a8482f')}, then: {look: [-2.6, 1.2, 5], tilt: 8}},
  {at: [0.5, 4.8], look: {height: 1.02, heads: 3.9, top: cloth('#d9a13a')}, then: {right: {to: [0.7, 1.5, 4.2], hand: 'loose'}}}, {at: [1.25, 5.1], look: {height: 1.12, heads: 4, hair: 'bob', top: cloth('#3f7a6a')}},
  {at: [2.7, 5.6], look: {height: 1.72, heads: 5.7, top: cloth('#6a4a3a')}}, {at: [-3.6, 7.6], look: {height: 1.62, heads: 5.4, hair: 'bun', wear: 'robe', top: cloth('#59466e')}}, {at: [-0.5, 7.9], look: {height: 1.7, heads: 5.7, top: cloth('#38505a')}},
  {at: [0.35, 8], look: {height: 1.6, heads: 5.5, hair: 'bob', wear: 'skirt', top: cloth('#c2703a')}, then: {tilt: -10, look: [-0.5, 1.3, 8]}}, {at: [2.3, 8.3], look: {height: 1.66, heads: 5.6, hair: 'short', wear: 'robe', top: cloth('#7a3322')}},
  {at: [-1.1, 3.3], look: {height: 1.05, heads: 3.9, top: cloth('#b8452f')}}, {at: [-0.45, 3.5], look: {height: 0.98, heads: 3.8, hair: 'bun', top: cloth('#4f7a9a')}, then: {look: [-1.1, 0.8, 3.3]}}, {at: [3.7, 7.4], look: {height: 1.6, heads: 5.5, hair: 'bun', top: cloth('#8a7a4a')}}, {at: [-2.5, 9.4], look: {height: 1.64, heads: 5.6, hair: 'curly', top: cloth('#4a4238')}},
];
const SEAT = 0.42;
/** 放映机的镜头在哪 */
const LENS: V3 = [1.15, 1.89, 11.25];
/** 房子：[在哪（x、z）, 转多少弧度, 多宽, 多高]，正面朝自己的 +z */
const HOMES: [number, number, number, number, number][] = [[-8.6, 3.4, 1.5, 8, 5.2], [-9, 11.6, 1.62, 7.4, 4.6], [8.8, 2.4, -1.5, 7.6, 4.8], [9.2, 10.4, -1.66, 8, 5.4], [-5.6, -6.4, 0.08, 7.6, 5.6], [2.6, -7.4, -0.05, 8.4, 6.2], [10.8, -6.2, -0.3, 7, 5.2]];

const night: Light = {sun: sunAt(34, -140), sunColor: [0.1, 0.14, 0.24], zenith: [0.008, 0.013, 0.03], horizon: [0.028, 0.036, 0.07], glow: [0, 0, 0], fog: 0.004};
const air: AirSettings = {haze: 0.006, veil: 0.35, disc: 0, stars: 0.5};
/** 幕布、左右两边屋檐下的灯、放映机旁边的灯 */
const LAMPS: Lamp[] = [
  {at: [0, 3.2, 0.2], aim: [0, 0, 5], color: [1, 0.62, 0.38], power: 30, size: 2, beam: 176},
  {at: [-6.4, 3.3, 6], aim: [-7, 0, 6], color: [1, 0.55, 0.22], power: 7, size: 0.3, beam: 170}, {at: [6.6, 3.2, 5], aim: [7.4, 0, 5], color: [1, 0.55, 0.22], power: 4.5, size: 0.3, beam: 170},
  {at: [3.4, 4.4, 9.5], aim: [3, 0, 8], color: [1, 0.66, 0.36], power: 2.6, size: 0.3, beam: 170},
];

/** 旧场景自己的光和镜头。镜头一直在走，风车一直在转，成了电影以后也不停 */
const dusk: Light = {sun: sunAt(9, 17), sunColor: [4.6, 2.5, 1.1], zenith: [0.035, 0.1, 0.2], horizon: [0.5, 0.25, 0.11], glow: [1.1, 0.45, 0.14], fog: 0.012};
const fieldPose = (t: number): CameraPose => ({eye: [-0.6 + t * 0.22, 1.5, 8], look: [-0.1 + t * 0.22, 2.35, 0], up: [0, 1, 0], fov: 40});
/** 风车：[脚下的位置, 大小, 转得多快, 起始角度]。第一架是主角 */
const MILLS: [V3, number, number, number][] = [
  [[0.35, 0, 0], 1, 1.5, 0.4], [[-3.4, 0.1, -5], 1, 1.3, 1.7], [[4.6, 0.2, -7], 1.05, 1.4, 0.9],
  [[-1.4, 0.3, -13], 1, 1.6, 2.6], [[-9, 0.4, -15], 1.1, 1.35, 0.2], [[8.5, 0.4, -20], 1.1, 1.5, 3.2], [[2.8, 0.5, -26], 1.1, 1.3, 1.2],
];

type Show = Path & {/** 往后退了几成 */ back(t: number): number; crowd: ReturnType<typeof createActing>[]};
export const world: World<Show> = {
  story: {
    title: '原来是一场露天电影', description: '傍晚的风车往后退，成了夜里老街上的一块幕布，一街的人在看。',
    beats: [
      {id: 'field', seconds: 1.7, label: '傍晚的风车'},
      {id: 'pull', seconds: 2.7, label: '往后退，风车留在幕布上'},
      {id: 'plaza', seconds: 2.6, label: '夜里的老街，大家在看电影'},
    ],
    words: {}, narration: [],
    sound: {
      spaces: [{from: ['field', 0], kind: 'field'}],
      layers: [{kind: 'wind', from: ['field', 0], to: ['pull', 0.6], gain: 0.5}, {kind: 'hum', from: ['pull', 0.3], to: ['plaza', 1], gain: 0.5}],
      hits: [{kind: 'whoosh', at: ['pull', 0.2], gain: 0.35}], sprinkles: [{kind: 'ticks', from: ['pull', 0.3], to: ['plaza', 1], perSecond: 18, gain: 0.25}], pads: [{from: ['pull', 0.4], to: ['plaza', 1], notes: [130.8, 196, 293.7], gain: 0.45}],
    },
  },
  air,
  look: cinema<Show>({grade: {...studio, bloomFrom: 1.2, bloom: 0.22, contrast: 1.06, vignette: 0.11}, air}),
  createPath: timeline => ({
    timeline, lightAt: () => night, lampsAt: () => LAMPS, subjectAt: () => SCREEN,
    cameraAt: t => {
      const start = timeline.when('field', 0.9), far = (at: number) => { const s = Math.max(0, at - start); return FULL + (16.2 - FULL) * softEase(0, 1, clamp01(s / PULL.seconds) ** 0.8) + PULL.drift * s * ease(0, PULL.seconds, s); }, [body, eyes] = [far(t), far(t - 0.2)];
      return {eye: add(SCREEN, [eyeX(body), eyeY(body), body]), look: add(SCREEN, [lookX(eyes), lookY(eyes), 0]), up: [0, 1, 0], fov: FOV};
    },
    back: t => ease(timeline.when('field', 0.9), timeline.when('pull', 0.6), t),
    crowd: AUDIENCE.map(({at: [x, z], look, then}) => createActing(timeline, look, [{beat: 'field', at: 0, sit: [x, SEAT * Math.min(1, look.height! / 1.5), z], turn: 180, look: [x * 0.4, 3, 0], left: 'rest', right: 'rest'}, ...(then ? [{beat: 'pull', at: 0.75, ...then}] : [])])),
  }),

  build(stage) {
    const {three} = stage;
    // ------------------------------------------------------------ 旧场景，拍成一张画
    const old = createPicture(stage, {haze: 0.012, veil: 0.7, disc: 1, stars: 0});
    const oldSky = createSky(three, stage.noise, old.stage.air);
    const hill = createSolids(old.stage, {
      geometry: new three.SphereGeometry(1, 128, 64), color: [0.09, 0.11, 0.035], roughness: 0.95,
      surface: 'vec4 g = noiseOn(vWorld*.037, n), f = noiseOn(vWorld*.31, n); float row = sin(vWorld.x*7. + 2.*sin(vWorld.z*.22) + 2.*g.g); albedo *= (.55 + .7*g.r + .14*(f.b - .5))*(.72 + .4*smoothstep(-.5, .7, row)*fadeDetail(vec2(vWorld.x*2.)));',
    });
    hill.place(0, [0, -30, -12], [70, 30.6, 40]);
    const lathe = (points: [number, number][]) => new three.LatheGeometry(new three.SplineCurve(points.map(p => new three.Vector2(...p))).getPoints(40), 32);
    // 逆着光：背光面是紫灰的，朝太阳那一侧慢慢亮起来。不这样写，亮边只有一丝，会碎成一串点
    const steel = {color: hex('#8f8c93'), roughness: 1, surface: 'glow = albedo*uSunColor*.5*smoothstep(-.6, .8, dot(n, uSun));'};
    const towers = createSolids(old.stage, {geometry: lathe([[0.078, 0], [0.066, 0.7], [0.054, 1.6], [0.04, 2.97]]), count: MILLS.length, ...steel});
    const hubs = createSolids(old.stage, {geometry: lathe([[0.001, -0.3], [0.05, -0.28], [0.066, -0.1], [0.066, 0.06], [0.05, 0.14], [0.001, 0.18]]).rotateX(Math.PI / 2), count: MILLS.length, ...steel});
    const blade = new three.CylinderGeometry(1, 1, 1, 24, 48).translate(0, 0.5, 0), corners = blade.getAttribute('position');
    for (let i = 0; i < corners.count; i += 1) {      // 根上是圆的，往外先变宽再收尖，越往外越平，带一点拧
      const [x, y, z] = [corners.getX(i), corners.getY(i), corners.getZ(i)], out = ease(0.02, 0.2, y), wide = (0.026 + 0.05 * out) * (1 - 0.8 * y ** 1.3), thick = 0.026 * (1 - 0.8 * y), twist = 0.5 * (1 - y) * out;
      const [a, b] = [x * wide - 0.03 * out * (1 - y), z * thick];
      corners.setXYZ(i, a * Math.cos(twist) - b * Math.sin(twist), y * 1.5, a * Math.sin(twist) + b * Math.cos(twist));
    }
    blade.computeVertexNormals();
    const blades = createSolids(old.stage, {geometry: blade, count: MILLS.length * 3, ...steel});
    MILLS.forEach(([at, size], i) => { towers.place(i, at, [size, size, size]); hubs.place(i, [at[0], at[1] + 3 * size, at[2]], [size, size, size]); });
    old.add(oldSky.mesh, hill.mesh, towers.mesh, hubs.mesh, blades.mesh);

    // ------------------------------------------------------------ 幕布：画面贴在布上，退开以后看得出布纹和褶子
    const uniforms = {uPicture: {value: old.texture}, uBack: {value: 0}};
    const screen = new three.Mesh(new three.PlaneGeometry(1, HEIGHT), new three.ShaderMaterial({
      uniforms, vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position, 1.); }',
      fragmentShader: `uniform sampler2D uPicture; uniform float uBack; varying vec2 vUv;
        void main(){ vec2 e = min(vUv, 1. - vUv);
          float fold = sin(vUv.x*21. + 2.*sin(vUv.y*4.))*.035 + sin(vUv.x*47. + 3.*vUv.y)*.018, edge = smoothstep(0., .012, min(e.x*1.78, e.y));
          gl_FragColor = vec4(texture2D(uPicture, vUv).rgb*mix(1., (1. + fold)*mix(.55, 1., edge)*1.05, uBack), 1.); }`,
    }));
    screen.position.set(...SCREEN);
    // 放映机到幕布的那道光，里面飘着灰。镜头从光里退出来以后才慢慢看得见
    const beam = new three.Mesh(new three.BufferGeometry(), new three.ShaderMaterial({
      uniforms: {uNoise: {value: stage.noise}, uBack: uniforms.uBack, ...stage.air.uniforms}, transparent: true, depthWrite: false, side: three.DoubleSide, blending: three.AdditiveBlending,
      vertexShader: 'attribute float aFar; varying float vFar; varying vec3 vAt; void main(){ vFar = aFar; vAt = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position, 1.); }',
      fragmentShader: 'uniform sampler2D uNoise; uniform float uTime; uniform float uBack; varying float vFar; varying vec3 vAt; void main(){ float dust = texture2D(uNoise, vAt.xz*.23 + vec2(uTime*.012, vAt.y*.4)).g, soft = abs(dot(normalize(cross(dFdx(vAt), dFdy(vAt)) + 1e-9), normalize(cameraPosition - vAt))); gl_FragColor = vec4(vec3(1., .86, .66)*.12*smoothstep(.6, 1., uBack)*(.3 + 1.2*dust)*soft*soft*pow(max(1. - vFar, 0.), 1.3), 1.); }',
    }));
    beam.frustumCulled = false;
    const sky = createSky(three, stage.noise, stage.air);
    // 青石板，走得久了，中间发亮
    const floor = createFloor(stage, {color: [0.1, 0.1, 0.105], wet: 0.4, rough: 0.55, surface: /* glsl */ `
      vec2 q = p/vec2(1.15, .62); q.x += .5*mod(floor(q.y), 2.) + .2*dice(vec3(floor(q.y))).x; vec2 at = abs(fract(q) - .5); vec3 r = dice(vec3(floor(q), 3.));
      float gap = smoothstep(.5, .47, at.x)*smoothstep(.5, .455, at.y); albedo *= (.55 + .7*r.x)*(.7 + .6*grain.r)*mix(.2, 1., gap); wet *= gap*(.35 + 1.1*r.y*smoothstep(.35, .65, grain.g)); rough += .2*r.z;`});
    const street = createStreet(stage), crowd = AUDIENCE.map(({look}) => createActor(stage, look));
    const near = [...street.near, ...crowd.flatMap(one => one.parts)], shadow = createShadow(stage, near, {center: [0, 1, 5], reach: 9, size: 1536, soft: 0.05});
    shadow.cover(floor, ...near);
    const parts = [old, oldSky, hill, towers, hubs, blades, sky, floor, shadow, ...street.parts, ...near, screen.geometry, screen.material, beam.geometry, beam.material];

    let full = [16, 9];
    return {
      objects: [old.mesh, shadow.mesh, screen, beam, sky.mesh, floor.mesh, street.group, ...crowd.map(one => one.group)],
      update(path, t) {
        MILLS.forEach(([at, size, speed, turn], i) => {
          for (let k = 0; k < 3; k += 1) blades.place(i * 3 + k, [at[0], at[1] + 3 * size, at[2] + 0.09], [size, size, size], [0, 0, turn - t * speed + (k * Math.PI * 2) / 3]);
        });
        blades.commit();
        const back = path.back(t), sharp = back < 1 ? 1 : 0.5;      // 幕布占满画面时，后面的街不用画；退远了，画面拍小一点也够清楚
        for (const one of [beam, sky.mesh, floor.mesh, street.group, ...crowd.map(({group}) => group)]) one.visible = back > 0;
        old.resize(full[0] * sharp, full[1] * sharp);
        old.shoot(fieldPose(t), dusk, t);
        uniforms.uBack.value = back;
        if (back === 0) return;
        crowd.forEach((one, i) => one.pose(path.crowd[i]!(t)));
        street.update(t);
        shadow.refresh();
      },
      resize(width, height) {
        full = [width, height];
        floor.setSize(width, height);
        screen.scale.x = (HEIGHT * width) / height;
        const half = (HEIGHT * width) / height / 2, [x, y] = SCREEN, N = 96;
        const rim = (i: number): V3 => { const a = (i / N) * Math.PI * 2, [c, s] = [Math.cos(a), Math.sin(a)], k = (c ** 4 + s ** 4) ** -0.25; return [x + half * c * k, y + (HEIGHT / 2) * s * k, 0.05]; };   // 圆角的方
        beam.geometry.setAttribute('position', new three.Float32BufferAttribute(Array.from({length: N}, (_, i) => [...LENS, ...rim(i), ...rim(i + 1)]).flat(), 3));
        beam.geometry.setAttribute('aFar', new three.Float32BufferAttribute(Array.from({length: N * 3}, (_, i) => (i % 3 ? 1 : 0)), 1));
        street.hang(half * 2);
      },
      dispose() { for (const part of parts) part.dispose(); },
    };
  },
};

// ---------------------------------------------------------------- 老街：幕布架子、凳子、放映机，两边的房子，一棵老树，几串灯
function createStreet(stage: Stage) {
  const {three} = stage, group = new three.Group(), parts: Solids[] = [], near: Solids[] = [], random = seededRandom(stage.seed);
  type Put = [at: V3, size?: V3, turn?: V3];
  const put = (to: THREE.Group, matter: Parameters<typeof createSolids>[1], spots: Put[], list = parts) => {
    const part = createSolids(stage, {...matter, count: spots.length});
    spots.forEach((spot, i) => part.place(i, ...spot));
    part.commit();
    to.add(part.mesh);
    list.push(part);
    return part;
  };
  const box = new three.BoxGeometry(1, 1, 1), tube = (points: V3[], thick: number) => new three.TubeGeometry(new three.CatmullRomCurve3(points.map(p => new three.Vector3(...p))), 60, thick, 12);
  // 幕布四边留着白布，用绳子绷在两根竹竿上
  const hem = put(group, {geometry: box.clone(), color: hex('#cfc3a8'), roughness: 0.95, surface: 'albedo *= .9 + .1*sin(vWorld.x*21.); glow = albedo*vec3(.1, .066, .04);'}, [[[0, 0, 0]], [[0, 0, 0]], [[0, 0, 0]], [[0, 0, 0]]]);
  const poles = put(group, {geometry: new three.CylinderGeometry(0.045, 0.06, 6.4, 20).translate(0, 3.2, 0), color: hex('#a08a4e'), roughness: 0.5, surface: 'float k = fract(vLocal.y*2.6); albedo *= .75 + .3*smoothstep(0., .06, k)*smoothstep(1., .97, k); n = normalize(n + vec3(0., (smoothstep(.06, 0., k) - smoothstep(.94, 1., k))*.8, 0.));'}, [[[0, 0, 0]], [[0, 0, 0]]]);
  const ropes = put(group, {geometry: new three.CylinderGeometry(0.008, 0.008, 1, 8), color: hex('#8a7a5c'), roughness: 0.9}, Array.from({length: 10}, (): Put => [[0, 0, 0]]));
  // 条凳：一人一张
  const oak = wood({color: hex('#6b4326'), scale: 3}), leg = (x: number, z: number, h: number): Put[] => [[-0.17, -0.1], [-0.17, 0.1], [0.17, -0.1], [0.17, 0.1]].map(([a, b]): Put => [[x + a!, h / 2, z + b!], [0.04, h, 0.04], [b! * 0.8, 0, -a! * 0.5]]);
  const stools = AUDIENCE.map(({at: [x, z], look}) => [x, z, SEAT * Math.min(1, look.height! / 1.5)] as const);
  put(group, {geometry: box.clone(), ...oak}, stools.flatMap(([x, z, h]): Put[] => [[[x, h - 0.025, z], [0.46, 0.05, 0.28]], ...leg(x, z, h - 0.04)]), near);
  // 放映机：架子、机身、两盘片子、镜头
  const shop = createWorkshop(stage, {size: 0.5}), iron = skins.plain([0.05, 0.06, 0.055], 0.45), steel = skins.brass([0.5, 0.5, 0.48]);
  const [px, pz] = [1.15, 11.7];
  for (const [a, b] of [[-0.22, -0.3], [0.22, -0.3], [-0.22, 0.3], [0.22, 0.3]] as const) shop.box([0.05, 1.55, 0.05], skins.wood([0.12, 0.06, 0.03]), {at: [px + a, 0.775, pz + b], round: 0.008});
  shop.box([0.56, 0.05, 0.76], skins.wood([0.12, 0.06, 0.03]), {at: [px, 1.57, pz], round: 0.01});
  shop.box([0.26, 0.42, 0.52], iron, {at: [px, 1.81, pz], round: 0.03});
  shop.box([0.13, 0.13, 0.2], steel, {at: [px, 1.89, pz - 0.34], round: 0.05});
  near.push(...[shop.build({wear: 0.4, grime: 0.3, dust: 0.1})].map(part => { part.commit(); group.add(part.mesh); return part; }));
  const reel = new three.CylinderGeometry(0.24, 0.24, 0.05, 64).rotateZ(Math.PI / 2), REELS: V3[] = [[px + 0.17, 2.31, pz - 0.2], [px + 0.17, 2.25, pz + 0.32]];
  const reels = put(group, {geometry: reel, color: [0.32, 0.32, 0.31], roughness: 0.35, metal: 1, surface: 'float r = length(vLocal.yz)*4.17, a = atan(vLocal.z, vLocal.y); if (r > .25 && r < .86 && abs(sin(a*2.5)) > .42) { albedo = vec3(.02, .015, .012); metal = 0.; rough = .5; }'}, REELS.map((at): Put => [at]), near);

  // 房子：楼下一排木板门，楼上白墙木格窗，青瓦顶
  const plaster = clay({color: hex('#b9b2a2'), scale: 0.4}), planks = wood({color: hex('#5a3620'), scale: 1.2, along: 'y'}), beams = wood({color: hex('#4a2d1b'), scale: 1}), tile = new three.CylinderGeometry(0.075, 0.085, 1, 12, 1, false, -Math.PI / 2, Math.PI).rotateX(-Math.PI / 2);
  HOMES.forEach(([x, z, turn, wide, tall], h) => {
    const home = new three.Group(), deep = 5, half = deep / 2, low = 2.5, pitch = 0.5, run = (half + 0.75) / Math.cos(pitch);
    home.position.set(x, 0, z);
    home.rotation.y = turn;
    group.add(home);
    const many = Math.round(wide / 1.9), step = wide / many, across = (i: number) => (i + 0.5) * step - wide / 2;
    put(home, {geometry: box.clone(), ...plaster, surface: `${plaster.surface} albedo *= mix(.55, 1., smoothstep(0., 1.4, vWorld.y))*mix(.75, 1.05, noiseOn(vWorld*.35, n).g);`}, [[[0, tall / 2, -half], [wide, tall, deep]], ...[-1, 1].map((side): Put => [[side * (wide / 2 - 0.02), tall, -half], [0.3, 0.01, 0.01]])]);
    // 山墙：三角形的一块
    const gable = new three.BufferGeometry(), up = Math.tan(pitch) * half;
    gable.setAttribute('position', new three.Float32BufferAttribute([-1, 1].flatMap(side => [[side * wide / 2, tall, 0], [side * wide / 2, tall + up, -half], [side * wide / 2, tall, -deep]].flat()), 3));
    gable.setIndex([0, 1, 2, 3, 5, 4]);
    gable.computeVertexNormals();
    put(home, {geometry: gable, thin: true, ...plaster}, [[[0, 0, 0]]]);
    for (const side of [1, -1]) {   // 前坡、后坡
      const slope = new three.Group();
      slope.position.set(0, tall + up + 0.08, -half);
      slope.rotation.set(side > 0 ? pitch : Math.PI - pitch, 0, 0);
      home.add(slope);
      put(slope, {geometry: box.clone(), color: hex('#23262a'), roughness: 0.85}, [[[0, side > 0 ? -0.04 : 0.04, run / 2], [wide + 0.7, 0.07, run]]]);
      if (side > 0) put(slope, {geometry: tile, thin: true, color: hex('#34383d'), roughness: 0.6, surface: 'albedo *= .55 + .8*vPick.x; albedo *= .6 + .4*smoothstep(.0, .12, fract(vWorld.y*4.3));'}, Array.from({length: Math.round((wide + 0.6) / 0.2)}, (_, i): Put => [[(i + 0.5) * 0.2 - (wide + 0.6) / 2, 0.01, run / 2], [1, 1, run + 0.05]]));
    }
    put(home, {geometry: new three.CylinderGeometry(0.13, 0.13, wide + 0.8, 16).rotateZ(Math.PI / 2), color: hex('#2b2e33'), roughness: 0.7}, [[[0, tall + up + 0.16, -half]]]);
    // 楼下的门板，门缝里漏着光；楼上的窗
    put(home, {geometry: box.clone(), ...planks, surface: `${planks.surface}{ float at = fract(vLocal.x*${(many * 4).toFixed(1)}); albedo *= .35 + .65*smoothstep(0., .07, at)*smoothstep(1., .93, at); glow = vec3(1., .5, .18)*.5*step(at, .03)*step(.55, dice(vec3(floor(vLocal.x*${(many * 4).toFixed(1)}), ${h}., 1.)).x)*step(.5, n.z*0. + 1.); }`}, [[[0, 1.2, 0.02], [wide - 0.5, 2.3, 0.08]]]);
    put(home, {geometry: new three.PlaneGeometry(1, 1), color: [0.02, 0.015, 0.01], roughness: 0.7, surface: /* glsl */ `{
      vec2 q = vLocal.xy*vec2(6., 7.); float bar = max(stripe(q.x, .16), stripe(q.y, .14)), leaf = stripe(vLocal.x*2. + .5, .07); vec3 r = dice(vec3(floor(vPick.xy*97.), 2.));
      float on = step(.42, r.x), who = smoothstep(.16, .13, length((vLocal.xy - vec2(r.y*.5 - .25, -.12))*vec2(1., .8)))*step(.72, r.z);          // 有的窗里坐着个人
      glow = vec3(1.25, .66, .26)*on*(1. - bar)*(1. - leaf)*(.45 + .6*smoothstep(.75, .1, length(vLocal.xy - vec2(0., .25))))*(1. - .85*who); albedo = mix(vec3(.02), vec3(.09, .045, .022), max(bar, leaf)); }`}, Array.from({length: many}, (_, i): Put => [[across(i), low + (tall - low) * 0.52, 0.045], [step * 0.62, (tall - low) * 0.56, 1]]));
    put(home, {geometry: box.clone(), ...beams}, [
      [[0, low, 0.1], [wide, 0.2, 0.24]], [[0, tall - 0.1, 0.06], [wide, 0.16, 0.16]],
      ...Array.from({length: many + 1}, (_, i): Put => [[i * step - wide / 2, tall / 2, 0.05], [0.18, tall, 0.18]]),
      ...Array.from({length: many}, (_, i): Put[] => { const [y, high, w] = [low + (tall - low) * 0.52, (tall - low) * 0.56, step * 0.62]; return [[[across(i), y - high / 2, 0.09], [w + 0.22, 0.09, 0.16]], [[across(i), y + high / 2, 0.09], [w + 0.14, 0.07, 0.12]], [[across(i) - w / 2, y, 0.08], [0.07, high, 0.1]], [[across(i) + w / 2, y, 0.08], [0.07, high, 0.1]]]; }).flat(),
    ]);
  });

  // 老树：右边一根主干，枝叶伸到街上来
  const T: V3 = [5.6, 0, 9.6], bark = {color: hex('#4a3b2c'), roughness: 0.95, surface: 'vec4 g = noiseOn(vWorld*vec3(1.6, .35, 1.6), n); albedo *= .4 + 1.1*g.r; n = bumped(n, vWorld*vec3(1.6, .35, 1.6), .09);'};
  const LIMBS: [V3[], number][] = [[[[0, -0.2, 0], [0.1, 1.6, 0.05], [-0.15, 3.2, 0], [-0.1, 4.6, -0.1]], 0.3], [[[-0.12, 3.3, 0], [-0.9, 4.5, 0.2], [-2.2, 5.3, 0.1], [-3.6, 5.6, -0.2]], 0.13], [[[-0.1, 4.2, 0], [0.8, 5.4, -0.6], [1.6, 6.3, -1.4]], 0.14], [[[-0.1, 4.5, -0.1], [-0.6, 5.8, -0.9], [-1.4, 6.6, -1.8]], 0.12], [[[-0.1, 4.4, 0], [0.3, 5.9, 0.7], [0.1, 7, 1.3]], 0.12]];
  for (const [points, thick] of LIMBS) put(group, {geometry: tube(points.map(([a, b, c]): V3 => [a + T[0], b, c + T[2]]), thick), ...bark}, [[[0, 0, 0]]], near);
  const leaf = new three.PlaneGeometry(1, 0.46, 6, 4), edge = leaf.getAttribute('position');
  for (let i = 0; i < edge.count; i += 1) { const [a, b] = [edge.getX(i), edge.getY(i)], w = Math.sqrt(Math.max(0, 1 - (2 * a) ** 2)); edge.setXYZ(i, a, b * w, 0.12 * a * a + 0.5 * Math.abs(b)); }
  leaf.computeVertexNormals();
  const CLUMPS: [V3, number][] = [[[-3.8, 5.8, -0.3], 1.1], [[-2.5, 6, 0.2], 1.2], [[-1.3, 5.7, -0.4], 1], [[1.7, 6.6, -1.6], 1.6], [[-1.5, 7, -1.9], 1.5], [[0.1, 7.3, 1.3], 1.6], [[0, 6.2, -0.4], 1.4]];
  put(group, {geometry: leaf, thin: true, color: hex('#3f6a2a'), through: [0.24, 0.4, 0.07], roughness: 0.45, surface: 'albedo *= .6 + .7*vPick.x;'}, CLUMPS.flatMap(([[a, b, c], r]) => Array.from({length: 260}, (): Put => { const [u, v, w] = [random() * 6.283, Math.acos(2 * random() - 1), r * Math.cbrt(random())], k = 0.2 + 0.12 * random(); return [[T[0] + a + w * Math.sin(v) * Math.cos(u) * 1.2, b + w * Math.cos(v) * 0.62, T[2] + c + w * Math.sin(v) * Math.sin(u)], [k, k, k], [random() * 6.3, random() * 6.3, random() * 6.3]]; })), near);

  // 灯串：从这边屋檐拉到那边屋檐、拉到树上
  const STRINGS: [V3, V3, number][] = [[[-6.6, 6.2, -1.2], [6.8, 6.1, -1.2], 0.4], [[-6.2, 5.5, 5.5], [5.5, 5.4, 9], 0.6], [[-6.4, 4.9, 12], [5.5, 5.2, 9.6], 0.7]], bulbs: Put[] = [];
  for (const [a, b, sag] of STRINGS) {
    const at = (u: number): V3 => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u - sag * 4 * u * (1 - u), a[2] + (b[2] - a[2]) * u];
    put(group, {geometry: tube(Array.from({length: 15}, (_, i) => at(i / 14)), 0.009), color: [0.02, 0.02, 0.02], roughness: 0.8}, [[[0, 0, 0]]]);
    for (let i = 1; i < 20; i += 1) { const [x, y, z] = at(i / 20); bulbs.push([[x, y - 0.07, z]]); }
  }
  put(group, {geometry: new three.SphereGeometry(0.036, 20, 14).scale(1, 1.25, 1), color: [0, 0, 0], surface: 'glow = vec3(3.4, 1.55, .45)*(.7 + .5*vPick.x);'}, bulbs);
  return {
    group, parts, near,
    update(t: number) { REELS.forEach((at, i) => reels.place(i, at, [1, 1, 1], [t * (i ? 2.2 : 1.7), 0, 0])); reels.commit(); },
    /** 幕布多宽，架子就撑多宽 */
    hang(wide: number) {
      const [x, y] = SCREEN, [side, top] = [wide / 2, HEIGHT / 2], P = side + 0.75;
      hem.place(0, [x, y + top + 0.05, -0.02], [wide + 0.2, 0.14, 0.01]);
      hem.place(1, [x, y - top - 0.05, -0.02], [wide + 0.2, 0.14, 0.01]);
      hem.place(2, [x - side - 0.04, y, -0.02], [0.12, HEIGHT, 0.01]);
      hem.place(3, [x + side + 0.04, y, -0.02], [0.12, HEIGHT, 0.01]);
      hem.commit();
      [-1, 1].forEach((s, i) => { poles.place(i, [x + s * P, 0, -0.05]); for (let k = 0; k < 5; k += 1) ropes.place(i * 5 + k, [x + s * (P + side + 0.15) / 2, y + (k - 2) * 0.95, -0.03], [1, P - side - 0.15, 1], [0, 0, Math.PI / 2]); });
      poles.commit();
      ropes.commit();
    },
  };
}
