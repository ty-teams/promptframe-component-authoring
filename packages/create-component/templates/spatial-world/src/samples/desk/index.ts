/**
 * 灯下：夜里一张桌子，一盏台灯。镜头贴着一枚金币看它的船，绕开币摞去读一封刚写完的信，再退开，看见写信的整张桌子。从头到尾一个镜头。
 *
 * 什么题目用它：钱、账、信、书、遗物，一件小东西牵出一个人、一件事。要热闹、要开阔的别用。
 * 亮点各管各的，只要其中一样就拿那一段：
 *   一盏灯的光       lampsAt 和 night：近处亮远处暗，影子贴着东西清楚、离远了散开，背光那边留一点冷的月色。写法见 stage/lamps.ts
 *   近看的金币       coin.ts 的 mint：浮雕、边、齿、划痕，图案用画笔画剪影就行，勋章、印章、铭牌都能用
 *   手写的信         letter.ts 的 createLetter：换 lines 就是另一封信
 *   从小东西退到全景  STOPS：每一行是一站，停多久、走多慢都在这里；机位、看哪里、焦距各走各的快慢，不会同时起步同时停
 */
import type * as THREE from 'three';
import {cinema, studio} from '../../stage/cinema';
import {add, hex, mix, scale, seededRandom, type V3} from '../../stage/maths';
import {createSolids, type Matter} from '../../stage/solids';
import {brick, cast, lacquer, wood, woven} from '../../stage/surfaces';
import type {Timeline} from '../../stage/timeline';
import type {Light, Moment, Path, World} from '../../stage/types';
import {COIN, mint, ship, wreath} from './coin';
import {createLetter} from './letter';

/** 灯泡在哪，照向哪 */
const [BULB, AIM]: [V3, V3] = [[-1.05, 1.32, -0.25], [0.05, 0, 0.2]];
/** 屋里几乎全黑，只剩窗外一点冷光给轮廓托底 */
const night: Light = {sun: [-0.5, 0.45, -0.75], sunColor: [0.07, 0.11, 0.2], zenith: [0.004, 0.006, 0.011], horizon: [0.008, 0.009, 0.013], glow: [0, 0, 0], fog: 0};
const air = {haze: 0, veil: 0, disc: 0, stars: 0};

/** 斜靠在币摞上的那一枚：中心、朝向 */
const HERO: {at: V3; faces: V3; spin: number} = {at: [0.393, 0.087, 0.48], faces: [-0.55, 0.72, 0.42], spin: -0.72};
/** 信放在哪，转了多少 */
const LETTER: {at: V3; turn: number} = {at: [-0.32, 0.013, 0.3], turn: -0.14};

/**
 * 镜头的几站。at 是哪一刻开始往那儿走，slow 是走得多慢（秒，走完九成大约要 5 倍）；eye、look 是到了以后在哪、看哪，sharp 是哪里清楚，fov 是焦距。
 * 到了也不停死：每一站都带着 drift，每秒接着往那边漂一点。
 */
type Stop = {beat: string; at: number; slow: number; eye: V3; look: V3; sharp: V3; fov: number; blur: number; drift: V3};
const STOPS: Stop[] = [
  {beat: 'coin', at: 0, slow: 1, eye: [0.27, 0.255, 0.6], look: [0.385, 0.112, 0.468], sharp: [0.385, 0.11, 0.47], fov: 27, blur: 0.45, drift: [0.014, -0.004, 0.012]},
  {beat: 'coin', at: 0.2, slow: 0.55, eye: [0.16, 0.35, 0.72], look: [0.4, 0.084, 0.478], sharp: HERO.at, fov: 27, blur: 0.5, drift: [0.016, -0.012, 0.012]},
  {beat: 'letter', at: 0, slow: 0.62, eye: [-0.1, 0.46, 0.72], look: [-0.15, 0, 0.25], sharp: [-0.15, 0.01, 0.25], fov: 30, blur: 0.4, drift: [-0.062, 0.004, 0.004]},
  {beat: 'all', at: 0, slow: 0.78, eye: [0.64, 1.3, 3.3], look: [-0.15, 0.46, -0.1], sharp: [-0.05, 0.1, 0.25], fov: 34, blur: 0.22, drift: [0.05, 0.03, 0.09]},
];

type Desk = Path & {focusAt(t: number): {distance: number; blur: number}};
const createPath = (timeline: Timeline): Desk => {
  const from = STOPS.map(stop => timeline.when(stop.beat, stop.at));
  /** 从静止慢慢走起来，中间最快，再长长地收住 */
  const go = (s: number, slow: number) => { const u = Math.max(0, s) / slow; return 1 - (1 + u + (u * u) / 2) * Math.exp(-u); };
  /** 一站一站叠着走：上一站还没停稳，下一站已经起步，所以没有一刻是停的。early 是比机位早多少秒 */
  const along = <T,>(pick: (stop: Stop) => T, blend: (a: T, b: T, u: number) => T, early: number) => (t: number) => STOPS.slice(1).reduce((now, stop, i) => blend(now, pick(stop), go(t - from[i + 1]! + early, stop.slow)), pick(STOPS[0]!));
  const mixed = (a: V3, b: V3, u: number): V3 => [mix(a[0], b[0], u), mix(a[1], b[1], u), mix(a[2], b[2], u)];
  // 退远要照倍数走，不然起步像被拽走：高和远一起按同一个倍数变
  const drift = (t: number): V3 => STOPS.reduce<V3>((sum, stop, i) => { const next = from[i + 1], s = Math.max(0, t - from[i]!), on = go(s, 1) * (next === undefined ? 1 : 1 - go(t - next, STOPS[i + 1]!.slow)); return add(sum, scale(stop.drift, (i ? s : t + 0.6) * on)); }, [0, 0, 0]);
  const eye = along(stop => stop.eye, mixed, 0), look = along(stop => stop.look, mixed, 0.42), sharp = along(stop => stop.sharp, mixed, 0.12), fov = along(stop => stop.fov, mix, -0.25), blur = along(stop => stop.blur, mix, 0);
  const cameraAt = (t: number) => ({eye: add(eye(t), drift(t)), look: add(look(t), scale(drift(t), 0.55)), up: [0, 1, 0] as V3, fov: fov(t), near: 0.02});
  return {
    timeline, cameraAt, lightAt: () => night,
    focusAt: t => ({distance: Math.hypot(...add(sharp(t), scale(cameraAt(t).eye, -1))), blur: blur(t)}),
    lampsAt: () => [{at: BULB, aim: AIM, color: [1, 0.68, 0.38], power: 6.5, size: 0.22, beam: 125}],
  };
};

export const world: World<Desk> = {
  story: {
    title: '灯下', description: '夜里一张桌子，一盏灯，一封刚写完的信。',
    beats: [{id: 'coin', seconds: 4.4, label: '贴着一枚金币'}, {id: 'letter', seconds: 5.2, label: '绕过去读信'}, {id: 'all', seconds: 6, label: '退开，整张桌子'}],
    words: {}, narration: [],
    sound: {
      // 画面里没有东西在动，声音就跟着镜头看到的东西走：看金币时一枚银币刚落稳，信进了画面才有人在写，看见笔搁着就停了，退开以后只剩一间安静的屋子
      layers: [{kind: 'room', from: ['coin', 0, -0.8], to: ['all', 1, 1], gain: 0.0085, pitch: [[['coin', 0], 1]]}, {kind: 'pen', from: ['letter', 0.14], to: ['letter', 0.76], gain: 0.115, pitch: [[['letter', 0], 1]]}],
      hits: [{kind: 'coin', at: ['coin', 0, 0.35], gain: 0.3}, {kind: 'clink', at: ['coin', 0.62], gain: 0.22}, ...Array.from({length: 15}, (_, i) => ({kind: 'clock' as const, at: ['coin', 0, 0.9 + i] as Moment, gain: 0.06}))],
      sprinkles: [], pads: [],
    },
  },
  air,
  look: cinema<Desk>({
    grade: {...studio, exposure: 1.05, bloom: 0.25, bloomFrom: 1.6, contrast: 1.08, vignette: 0.09, grain: 0.012, contact: 0.9},
    air,
    extras: () => ({focus: (path, t) => path.focusAt(t)}),
  }),
  createPath,

  build(stage) {
    const {three} = stage, random = seededRandom(stage.seed), parts: ReturnType<typeof createSolids>[] = [];
    const one = (geometry: THREE.BufferGeometry, matter: Omit<Matter, 'geometry'>, at: V3 = [0, 0, 0], turn: V3 = [0, 0, 0]) => {
      const part = createSolids(stage, {...matter, geometry});
      part.place(0, at, [1, 1, 1], turn);
      parts.push(part);
    };
    const lathe = (points: [number, number][], around = 96) => new three.LatheGeometry(points.map(p => new three.Vector2(...p)), around);

    one(new three.BoxGeometry(5.4, 0.2, 2.8), wood({color: hex('#5b3620'), scale: 0.9}), [0, -0.1, 0]);
    one(new three.PlaneGeometry(9, 5), brick({color: hex('#7c4334'), scale: 1}), [0, 1.2, -1.45]);
    one(new three.BoxGeometry(1.5, 0.012, 1.15), woven({color: hex('#2f4a46'), scale: 2.4}), [-0.32, 0.006, 0.32], [0, 0.12, 0]);

    const letter = createLetter(three, {lines: ['见字如面', '灯油将尽，长话短说。', '这几枚金币，是还你的。', '当年你一枚一枚数给我，', '我一枚也没有忘。', '路远天寒，千万珍重。'], sign: '冬夜 灯下', seal: '平安'});
    one(letter.geometry, letter, LETTER.at, [0, LETTER.turn, 0]);

    // 一摞金币，几枚散着的，一枚斜靠着，正好把船亮给镜头
    const loose: [number, number][] = [[0.23, 0.9], [0.66, 0.66], [0.78, 0.5], [0.47, 0.8], [0.4, 0.23]], h = COIN.thick / 2;
    const coins = createSolids(stage, {count: 9 + loose.length, ...mint(three, {front: ship, back: wreath})});
    for (let i = 0; i < 8; i += 1) coins.place(i, [0.55 + (random() - 0.5) * 0.02, h + i * COIN.thick, 0.36 + (random() - 0.5) * 0.02], [1, 1, 1], [i % 3 === 1 ? Math.PI : 0, random() * 6, 0]);
    loose.forEach(([x, z], i) => coins.place(8 + i, [x, h, z], [1, 1, 1], [i % 2 ? Math.PI : 0, random() * 6, 0]));
    const lean = new three.Quaternion().setFromUnitVectors(new three.Vector3(0, 1, 0), new three.Vector3(...HERO.faces).normalize()).multiply(new three.Quaternion().setFromAxisAngle(new three.Vector3(0, 1, 0), HERO.spin)), {x, y, z} = new three.Euler().setFromQuaternion(lean);
    coins.place(8 + loose.length, HERO.at, [1, 1, 1], [x, y, z]);
    parts.push(coins);

    // 墨水瓶、一支蘸过墨的钢笔
    const brass = cast({color: hex('#8a6a34'), scale: 1.5}), glass = lacquer({color: hex('#0b1a30')});
    one(lathe([[0, 0], [0.15, 0], [0.165, 0.008], [0.17, 0.025], [0.17, 0.19], [0.16, 0.215], [0.085, 0.245], [0.072, 0.255], [0.072, 0.3], [0, 0.3]], 10), {...glass, roughness: 0.08}, [0.78, 0, -0.2], [0, 0.2, 0]);
    one(lathe([[0, 0], [0.082, 0], [0.088, 0.006], [0.088, 0.055], [0.08, 0.064], [0, 0.066]]), brass, [0.78, 0.285, -0.2]);
    one(lathe([[0, -0.36], [0.016, -0.355], [0.026, -0.3], [0.031, -0.1], [0.031, 0.1], [0.027, 0.2], [0.021, 0.28], [0.019, 0.33], [0.022, 0.345], [0.02, 0.352], [0, 0.352]]), {
      ...lacquer({color: hex('#0d0b0a')}), surface: `${lacquer({color: hex('#0d0b0a')}).surface}{ float y = vLocal.y; if (abs(y - .112) < .014 || abs(y + .3) < .008 || abs(y - .345) < .008) { albedo = vec3(.8, .5, .17); metal = 1.; rough = .24; } }`,
    }, ...PEN(0, 0));
    one(nib(three), {color: hex('#e0ac4c'), metal: 1, roughness: 0.2, thin: true, surface: '{ float s = abs(vLocal.x); if (s < .0007 && vLocal.y > .03) { albedo *= .05; } if (length(vec2(vLocal.x, vLocal.y - .03)) < .0035) albedo *= .04; albedo = mix(albedo, vec3(.01, .014, .03), smoothstep(.055, .075, vLocal.y + .012*ownNoise(9.).g)); }'}, ...PEN(0.345, 0.006));
    // 茶杯和两本书
    one(lathe([[0, 0.012], [0.1, 0.012], [0.105, 0], [0.12, 0], [0.125, 0.014], [0.17, 0.07], [0.195, 0.17], [0.203, 0.3], [0.199, 0.306], [0.194, 0.3], [0.186, 0.17], [0.16, 0.08], [0, 0.05]]), {...lacquer({color: hex('#d8cdb8')}), thin: true}, [1.25, 0, 0.2]);
    one(new three.CircleGeometry(0.19, 64).rotateX(-Math.PI / 2), {color: hex('#3a1808'), roughness: 0.06}, [1.25, 0.225, 0.2]);
    for (const [size, color, at, turn] of [[[0.85, 0.11, 0.6], '#6a2320', [1.25, 0, -0.75], -0.28], [[0.74, 0.09, 0.52], '#22324a', [1.22, 0.112, -0.74], -0.1]] as [V3, string, V3, number][]) {
      const [w, tall, d] = size, cover = woven({color: hex(color), scale: 5}), dy = (y: number): V3 => [at[0], at[1] + y, at[2]];
      one(new three.BoxGeometry(w, 0.01, d), cover, dy(0.005), [0, turn, 0]); one(new three.BoxGeometry(w, 0.01, d), cover, dy(tall - 0.005), [0, turn, 0]);
      one(new three.BoxGeometry(w - 0.03, tall - 0.02, d - 0.03), {color: hex('#cdb98e'), roughness: 0.95, surface: 'albedo *= .62 + .5*noiseOn(vec3(vLocal.x*.3, vLocal.y*26., vLocal.z*.3), vec3(0., 0., 1.)).b;'}, dy(tall / 2), [0, turn, 0]);
    }

    // 台灯：底座、弯杆、灯罩、灯泡。灯罩口对着 AIM
    one(lathe([[0, 0], [0.25, 0], [0.26, 0.008], [0.26, 0.026], [0.25, 0.034], [0.2, 0.045], [0.1, 0.062], [0.04, 0.085], [0, 0.085]]), brass, [-1.62, 0, -0.55]);
    const toward = new three.Vector3(...AIM).sub(new three.Vector3(...BULB)).normalize(), back = (far: number) => new three.Vector3(...BULB).addScaledVector(toward, -far);
    const arm = new three.CatmullRomCurve3([new three.Vector3(-1.62, 0.07, -0.55), new three.Vector3(-1.72, 0.9, -0.55), new three.Vector3(-1.5, 1.55, -0.45), back(0.24)]);
    one(new three.TubeGeometry(arm, 90, 0.02, 20), {color: hex('#a8803e'), metal: 1, roughness: 0.3});
    const shade = lathe([[0.03, 0.26], [0.045, 0.24], [0.09, 0.2], [0.14, 0.13], [0.2, 0.02], [0.23, -0.05]]);
    shade.applyQuaternion(new three.Quaternion().setFromUnitVectors(new three.Vector3(0, -1, 0), toward));
    one(shade, {
      color: hex('#163b2e'), roughness: 0.18, thin: true,
      // 朝里的一面是被灯泡照亮的奶白色：眼睛在这一点的“轴心那一侧”，看到的就是里面
      declare: 'uniform vec3 uAxis;', uniforms: {uAxis: {value: toward}},
      surface: 'if (dot(vLocal - uAxis*dot(vLocal, uAxis), cameraPosition - vWorld) < 0.) { albedo = vec3(.5, .42, .3); glow = vec3(1.3, .85, .45); }',
    }, back(0.03).toArray() as V3);
    one(new three.SphereGeometry(0.06, 32, 20), {color: [0.8, 0.7, 0.5], surface: 'glow = vec3(6., 4., 2.);'}, back(0.04).toArray() as V3);

    for (const part of parts) part.commit();
    return {
      objects: parts.map(part => part.mesh),
      update() {},
      dispose() { for (const part of parts) part.dispose(); },
    };
  },
};

/** 笔搁在信的左上角，尖朝着落款，像刚写完放下。along 是顺着笔身往前多少，up 是抬高多少 */
const PEN = (along: number, up: number): [V3, V3] => { const turn = 0.72; return [[-0.83 + Math.cos(turn) * along, 0.05 + up - along * 0.03, -0.04 + Math.sin(turn) * along], [0, -turn, -Math.PI / 2 - 0.03]]; };

/** 笔尖：一片弯着的薄金，往前收成一个点。尖在 +y */
function nib(three: typeof THREE) {
  const shape = new three.PlaneGeometry(2, 1, 16, 24), spot = shape.getAttribute('position');
  for (let i = 0; i < spot.count; i += 1) { const u = spot.getX(i), v = spot.getY(i) + 0.5, wide = 0.0185 * (1 - v) ** 0.62 + 0.0008, a = u * 1.15 * (1 - 0.5 * v); spot.setXYZ(i, Math.sin(a) * wide, v * 0.1, Math.cos(a) * wide - 0.012 * (1 - v)); }
  shape.computeVertexNormals();
  return shape;
}
