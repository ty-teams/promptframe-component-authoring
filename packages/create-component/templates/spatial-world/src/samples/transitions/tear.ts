/**
 * 一整张画从中间撕开，撕口就是分界线：左边是有老树的院子，右边是同一个院子、同一个孩子，树没了。停稳以后把撕口推过去、再推回来，两边各看一遍。
 *
 * 什么题目用它：有它没它、做了没做、从前现在；换场和左右对比一次做完。
 * 接缝在哪：没有切换。开头的整幅画就是贴在镜头前的一张纸，另一个世界一直在它后面，两边用同一台镜头，所以撕到哪、推到哪都对得上。
 *   撕口顺着树干走，一边是半棵树，一边是树桩，不用字也看得懂。
 * 亮点各管各的，只要其中一样就拿那一段：
 *   撕开           RIP 和 stage/paper.ts：撕到哪、毛边、卷起来，声音在 SHREDS
 *   推过去推回来    edge：撕口停在哪，两边就各露多少
 *   同一处差一样    yard(stage, alive)：一个函数搭两遍
 * 换成别的：改 yard，同一个函数搭两遍，alive 是真是假决定两边差什么。差的那样东西放在画面正中，两边都留一个一样的人或物，才比得出来。
 *   撕的快慢改 RIP，声音跟着改 SHREDS；撕口推到哪、停多久改 createPath 里的 edge；纸的样子改 stage/paper.ts。
 */
import type * as THREE from 'three';
import {carry, createActing, createActor, wool, type Acting, type ActorLook} from '../../stage/actor';
import {cinema, studio} from '../../stage/cinema';
import {add, clamp01, curve, ease, hex, mix, mix3, seededRandom, softEase, type V3} from '../../stage/maths';
import {createPaper} from '../../stage/paper';
import {createPicture} from '../../stage/picture';
import {createSky} from '../../stage/sky';
import {createShadow, createSolids, type Solids} from '../../stage/solids';
import {clay, wood} from '../../stage/surfaces';
import {createRig, sunAt, type Timeline} from '../../stage/timeline';
import type {AirSettings, CameraKey, Light, Path, Stage, World} from '../../stage/types';

/** 撕到几成：[tear 这一段的几分之几, 撕下多少]，1 是撕到底，2.4 是右半张全走了。先试一下，一口气撕，卡一下，再到底 */
const RIP: [number, number][] = [[0, 0], [0.1, 0.05], [0.17, 0.07], [0.4, 0.46], [0.47, 0.5], [0.72, 1.08], [1, 2.42]];
const rip = curve(RIP.map(([at]) => at), RIP.map(([, far]) => far));
/** 撕的声音照着上面分三段：[从, 到, 每秒几粒, 多响] */
const SHREDS: [number, number, number, number][] = [[-0.03, 0.18, 24, 1], [0.14, 0.48, 48, 1], [0.44, 0.78, 72, 1.2]];

const camera: CameraKey[] = [
  {beat: 'whole', at: 0, eye: [0.35, 1.45, 9], look: [0, 2.02, 0], fov: 32},
  {beat: 'with', at: 1, eye: [-0.3, 1.5, 8.4], look: [0, 1.98, 0], fov: 32},
];
const day: Light = {sun: sunAt(43, -116), sunColor: [3.3, 2.45, 1.45], zenith: [0.06, 0.15, 0.33], horizon: [0.62, 0.58, 0.5], glow: [0.6, 0.4, 0.2], fog: 0.004};
const air: AirSettings = {haze: 0.007, veil: 0.8, disc: 0, stars: 0};

const BOY: ActorLook = {height: 1.12, heads: 2.9, hair: 'short', hairColor: hex('#2e1d14'), top: wool({color: hex('#d8432b'), scale: 4}), pants: wool({color: hex('#39506b'), scale: 4})};
const GRAN: ActorLook = {height: 1.42, heads: 3.6, hair: 'bun', hairColor: hex('#b9b2a8'), skin: hex('#c98f6c'), top: wool({color: hex('#6f7f9f'), scale: 3}), pants: wool({color: hex('#3d3f4c'), scale: 3})};
/** 秋千挂在哪、绳子多长、座板离“脚下”多高；树桩多高；奶奶的凳子和扇子 */
const [HOOK, ROPE, SEAT, STUMP, STOOL, FAN]: [V3, number, number, number, V3, V3] = [[-0.98, 2.62, -0.06], 1.8, 0.33, 0.42, [0.86, 0.33, 0.35], [0.54, 0.78, 0.71]];
const swingAt = (t: number) => 0.36 * Math.sin(t * 2.15 - 0.6);

type Yard = Path & {rider: Acting; gran: Acting; alone: Acting; rip(t: number): number; edge(t: number): number};
const createPath = (timeline: Timeline): Yard => {
  const {when} = timeline;
  const rig = createRig(timeline, camera);
  return {
    timeline, lightAt: () => day, cameraAt: t => ({up: [0, 1, 0], ...rig(t)}),
    rip: t => rip(clamp01((t - when('tear', 0)) / (when('tear', 1) - when('tear', 0)))),
    edge: t => -0.7 * softEase(when('without', 0), when('without', 0.5), t) + 1.6 * softEase(when('with', 0), when('with', 0.6), t),
    // 坐在秋千上：位置都按秋千自己的坐标写，整个人跟着秋千一起转
    rider: createActing(timeline, BOY, [
      {beat: 'whole', at: 0, sit: [0, SEAT, 0], turn: 0, look: [0.5, 0.9, 3], mood: 'happy', left: {to: [0.19, SEAT + 0.45, 0.05], thick: 0.014}, right: {to: [-0.19, SEAT + 0.45, 0.05], thick: 0.014}},
      {beat: 'without', at: 0.6, look: [2, 0.9, 1.5]},
      {beat: 'with', at: 0.7, look: [0.2, 1.4, 3]},
    ]),
    gran: createActing(timeline, GRAN, [
      {beat: 'whole', at: 0, sit: STOOL, turn: -32, look: t => [HOOK[0] + Math.sin(swingAt(t)), 1.2, 0.6], mood: 'happy', right: {to: FAN, thick: 0.016, take: 'fan'}, left: 'rest'},
      {beat: 'whole', at: 0.02, right: {near: t => [-0.05 + 0.05 * Math.sin(t * 5), 0.02, 0.22], hand: 'grip', thick: 0.016}, takes: 0.4},
    ]),
    alone: createActing(timeline, BOY, [
      {beat: 'whole', at: 0, sit: [0.2, STUMP, 0], turn: 24, look: [0.55, 0.1, 1.5], mood: 'worried', bend: 12, tilt: 5},
      {beat: 'without', at: 0.28, look: [-0.7, 3.4, 1.6], bend: 0, tilt: -4},   // 抬头看看原来有树的地方
      {beat: 'without', at: 0.86, look: [0.3, 0.1, 1.5], bend: 14, tilt: 6},
    ]),
  };
};

/** 一根根枝干拼成一个几何体：每根给走过的点和各处的粗细，ridge 是树根鼓起来多少，sawn 是顶上锯平。aBark 是自己加的顶点数据：离中心多远（画年轮用）、是不是锯开的面 */
const limbs = ({three}: Stage, list: {path: V3[]; thick: number[]; ridge?: number; sawn?: boolean}[]) => {
  const [position, bark, index]: [number[], number[], number[]] = [[], [], []];
  for (const {path, thick, ridge = 0, sawn} of list) {
    const [rows, around, first] = [28, ridge ? 72 : 18, position.length / 3];
    const line = new three.CatmullRomCurve3(path.map(p => new three.Vector3(...p)));
    const width = curve(thick.map((_, i) => i / (thick.length - 1)), thick);
    const {normals, binormals} = line.computeFrenetFrames(rows);
    const put = (u: number, k: number, size: number, cap: number) => {
      const [p, a] = [line.getPointAt(u), (k / around) * Math.PI * 2];
      const r = width(u) * size * (1 + ridge * (0.13 * Math.sin(a * 5 + 1) + 0.08 * Math.sin(a * 9 + 4)) * (1.2 - u));
      p.addScaledVector(normals[Math.round(u * rows)]!, Math.cos(a) * r).addScaledVector(binormals[Math.round(u * rows)]!, Math.sin(a) * r);
      position.push(p.x, p.y, p.z);
      bark.push(r, cap);
    };
    for (let i = 0; i <= rows; i += 1) for (let k = 0; k <= around; k += 1) put(i / rows, k, 1, 0);
    if (sawn) for (const size of [1, 0]) for (let k = 0; k <= around; k += 1) put(1, k, size, 1);
    for (let i = 0; i < rows + (sawn ? 2 : 0); i += 1) {
      if (i === rows) continue; // 树皮和锯面之间断开，边才是硬的
      for (let k = 0; k < around; k += 1) {
        const [a, b] = [first + i * (around + 1) + k, first + (i + 1) * (around + 1) + k];
        index.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
  }
  const geometry = new three.BufferGeometry();
  geometry.setAttribute('position', new three.Float32BufferAttribute(position, 3));
  geometry.setAttribute('aBark', new three.Float32BufferAttribute(bark, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
};

/** 院子。搭两遍，alive 是树还在不在 */
function yard(stage: Stage, alive: boolean) {
  const {three} = stage;
  const random = seededRandom(stage.seed + 7); // 两边用同一串随机数，草和盆的位置才一样
  const spread = (a: number, b: number) => a + (b - a) * random();
  const set = (input: Parameters<typeof createSolids>[1], ...places: [V3, V3?, V3?][]) => {
    const one = createSolids(stage, {...input, count: places.length});
    places.forEach((place, i) => one.place(i, ...place));
    return one;
  };
  const box = new three.BoxGeometry(1, 1, 1);
  const sky = createSky(three, stage.noise, stage.air);
  const ground = set({
    geometry: new three.PlaneGeometry(60, 60).rotateX(-Math.PI / 2), color: alive ? hex('#6f6a3c') : hex('#b08d62'), roughness: 1,
    surface: alive
      ? 'vec4 g = noiseOn(vWorld*.11, n), f = noiseOn(vWorld*.9, n); albedo = mix(albedo, vec3(.1, .17, .035), smoothstep(.3, .62, g.r + .3*(f.g - .5)))*(.65 + .7*f.b); n = bumped(n, vWorld*.9, .03);'
      : 'vec4 g = noiseOn(vWorld*.11, n), f = noiseOn(vWorld*.5, n); float crack = smoothstep(.035, .0, abs(f.g - .5)); albedo *= (.8 + .4*g.r)*(1. - .4*crack); n = bumped(n, vWorld*.9, .03);',
  }, [[0, 0, 0]]);
  // ---- 墙、瓦、门、花盆：两边一样
  const wall = set({
    geometry: box, color: hex('#c49f72'), roughness: 0.95,
    surface: `vec4 g = noiseOn(vWorld*.16, n), f = noiseOn(vWorld*vec3(.5, .12, .5), n); albedo *= .78 + .3*g.r; albedo *= mix(1., .66, smoothstep(.45, .8, f.g)*smoothstep(1.6, .2, vWorld.y)); n = bumped(n, vWorld*.35, .02);
      vec4 h = noiseOn(vWorld*.23 + 3.7, n); float bare = smoothstep(.02, .05, h.g + .25*(h.b - .5) - .58 - .12*vWorld.y), row = vWorld.y/.085;   // 墙皮掉了，露出里头的砖
      vec3 brick = vec3(.3, .13, .075)*(.7 + .7*noiseOn(vec3(floor(vWorld.x/.24 + .5*mod(floor(row), 2.))*.37, floor(row)*.61, .5), vec3(0., 0., 1.)).g)*(1. - .5*max(stripe(row, .14), stripe(vWorld.x/.24 + .5*mod(floor(row), 2.), .05)));
      albedo = mix(albedo, brick, bare);`,
  }, [[-3.6, 0.95, -3.6], [9.2, 1.9, 0.24]], [[6.6, 0.95, -3.6], [8.4, 1.9, 0.24]], [[1.7, 2.32, -3.6], [1.6, 0.16, 0.3]]);
  const tiles = set({geometry: new three.CylinderGeometry(0.075, 0.075, 0.52, 14, 1, false).rotateX(Math.PI / 2), color: hex('#4a4d52'), roughness: 0.85}, ...Array.from({length: 110}, (_, i): [V3] => {
    const x = -8.1 + i * 0.16;
    return [[x, Math.abs(x - 1.7) < 0.92 ? 2.44 : 1.94, -3.6]];
  }));
  const gate = set({geometry: box, color: hex('#2f6f86'), roughness: 0.7, surface: 'vec4 g = noiseOn(vWorld*vec3(1.5, .1, 1.5), n); albedo *= (.7 + .5*g.g)*(1. - .6*stripe(vLocal.x*vSize.x/.145, .07));'}, ...[-0.33, 0.33].map((x): [V3, V3] => [[1.7 + x, 1.1, -3.62], [0.65, 2.2, 0.08]]), [[0.98, 1.12, -3.58], [0.12, 2.28, 0.3]], [[2.42, 1.12, -3.58], [0.12, 2.28, 0.3]]);
  /** 墙外远处的山 */
  const hills = set({geometry: new three.SphereGeometry(1, 64, 32), color: alive ? hex('#33502e') : hex('#7d6a48'), roughness: 1, surface: 'albedo *= .6 + .8*noiseOn(vWorld*.05, n).g;'},
    [[-26, -4, -62], [30, 13, 14]], [[24, -5, -78], [40, 16.5, 14]], [[2, -6, -110], [60, 21, 14]]);
  const pot = new three.LatheGeometry([[0, 0], [0.15, 0], [0.21, 0.27], [0.24, 0.3], [0.21, 0.33], [0.18, 0.29], [0, 0.28]].map(([x, y]) => new three.Vector2(x, y)), 40);
  const POTS: V3[] = [[-3.6, 0, -3], [-3, 0, -3.1], [-2.35, 0, -3], [2.9, 0, -3.05], [3.55, 0, -2.95], [-0.6, 0, -3.1]];
  const pots = set({geometry: pot, ...clay({color: hex('#a8583a'), scale: 3})}, ...POTS.map((at): [V3, V3] => [at, [1, spread(0.9, 1.3), 1]]));

  // ---- 草：同样的位置，树荫下又密又绿，晒着的又稀又黄
  const blades = new three.BufferGeometry();
  blades.setAttribute('position', new three.Float32BufferAttribute([0, 1, 2, 3].flatMap(i => {
    const [x, z] = [Math.cos(i * 1.7) * 0.03, Math.sin(i * 1.7) * 0.03];
    return [x - z * 0.3, 0, z + x * 0.3, x + z * 0.3, 0, z - x * 0.3, x * 2.6, 0.13 + 0.04 * i, z * 2.6];
  }), 3));
  blades.computeVertexNormals();
  const grass = createSolids(stage, {
    geometry: blades, count: alive ? 6200 : 800, thin: true, color: alive ? hex('#4d6f2c') : hex('#bd9d55'), roughness: 1,
    surface: 'albedo *= mix(vec3(.5, .62, .55), vec3(1.25, 1.1, .75), vPick.x)*smoothstep(-.06, .16, vLocal.y); n = normalize(n + vec3(0., 2.4, 0.));',
  });
  for (let i = 0; i < (alive ? 6200 : 800); i += 1) {
    const [x, z, size] = [spread(-6.6, 6.6), spread(-3.4, 2.6), spread(0.5, 1.25)];
    grass.place(i, [x, 0, z], [size, size * (Math.abs(x - 0.9 + z * 0.25) < 0.4 ? 0.3 : 1), size], [0, spread(0, 6), 0]);
  }

  // ---- 树，或者树桩
  const trunk = [[0, -0.05, -0.3], [0.02, 0.9, -0.3], [-0.04, 1.8, -0.28], [0.03, 2.75, -0.3], [0.1, 3.7, 0.05], [0.1, 4.6, 0.6]] as V3[];
  /** 枝子：从树干多高的地方分出来，长到哪 */
  const boughs: [number, V3][] = [[2.15, [-2.6, 3.5, 0.3]], [2.45, [2.5, 3.75, 0.2]], [2.6, [-1.1, 4.5, -1]], [2.65, [1, 4.6, -0.9]]];
  const tree = createSolids(stage, {
    geometry: limbs(stage, alive
      ? [{path: trunk, thick: [0.55, 0.36, 0.31, 0.27, 0.16, 0.05], ridge: 1}, ...boughs.map(([from, end]) => ({path: [[0, from, -0.3], mix3([0, from, -0.3], add(end, [0, -0.35, 0]), 0.35), mix3([0, from, -0.3], add(end, [0, -0.2, 0]), 0.7), end] as V3[], thick: [0.21, 0.15, 0.1, 0.04]}))]
      : [{path: [trunk[0]!, [0, STUMP * 0.5, -0.3], [0, STUMP, -0.3]], thick: [0.55, 0.45, 0.42], ridge: 1, sawn: true}]),
    color: hex('#6b5440'), roughness: 0.95,
    surface: /* glsl */ `
      vec3 q = vWorld*vec3(1.1, .22, 1.1); vec4 g = noiseOn(q, n);
      if (vBark.y < .5) { albedo *= .35 + 1.1*g.g; n = bumped(n, q, .09); }
      else { float r = vBark.x*26. + 1.6*(g.r - .5); albedo = vec3(.52, .36, .2)*mix(.8, .62 + .5*fract(r), fadeDetail(r))*(1. - .5*smoothstep(.38, .42, vBark.x)); }`,
  });
  const solid: Solids[] = [wall, tiles, gate, pots, tree];
  const moving: Solids[] = [];
  const people: ReturnType<typeof createActor>[] = [];
  const objects: THREE.Object3D[] = [sky.mesh, ground.mesh, grass.mesh];
  let act: (path: Yard, t: number) => void;

  if (alive) {
    const leaf = new three.PlaneGeometry(1, 1, 2, 4).translate(0, 0.5, 0);
    const p = leaf.getAttribute('position');
    for (let i = 0; i < p.count; i += 1) {
      const [x, y] = [p.getX(i), p.getY(i)];
      p.setXYZ(i, x * 0.62 * Math.sin(Math.PI * Math.min(1, y * 0.93 + 0.05)) ** 0.8, y, Math.abs(x) * 0.16 - 0.25 * y * y);
    }
    leaf.computeVertexNormals();
    const CLUMPS: [V3, V3][] = [
      [[-2.5, 3.75, 0.3], [1.15, 0.75, 1]], [[-1.35, 4.25, 0.5], [1.1, 0.75, 1]], [[-3.5, 4.3, -0.2], [0.95, 0.7, 0.9]], [[0, 4.1, 0.75], [1.05, 0.65, 0.8]], [[1.35, 4.2, 0.35], [1.1, 0.75, 1]], [[2.45, 3.85, 0.2], [1.15, 0.75, 1]],
      [[3.5, 4.35, -0.3], [0.95, 0.7, 0.9]], [[-1.2, 4.5, -1.2], [1.3, 0.85, 1]], [[1.2, 4.6, -1.2], [1.3, 0.85, 1]], [[0, 5.2, -0.2], [1.6, 0.8, 1.3]], [[-2.2, 5, -0.4], [1.3, 0.8, 1.1]], [[2.2, 5.1, -0.4], [1.3, 0.8, 1.1]],
      [[-2.1, 4.5, 1.8], [1.2, 0.6, 0.9]], [[-0.3, 4.65, 2], [1.2, 0.6, 0.9]], [[1.3, 4.6, 1.7], [1.2, 0.6, 0.9]],
      ...[-4.2, -2.4, -0.6, 1.1, 2.8].map((x, i): [V3, V3] => [[x, 4.9, 3.3 + 0.5 * (i % 2)], [1, 0.5, 0.9]]),   // 这一排在画面上边以外，只为了把树荫铺到前面的草地上
    ];
    /** 树冠上的小叶子，绕着中间一圈八个三角 */
    const small = new three.BufferGeometry();
    small.setAttribute('position', new three.Float32BufferAttribute([0, 0.5, -0.05, 0, 0, 0, 0.2, 0.18, 0.05, 0.29, 0.45, 0.07, 0.19, 0.76, 0, 0, 1, -0.14, -0.19, 0.76, 0, -0.29, 0.45, 0.07, -0.2, 0.18, 0.05], 3));
    small.setIndex(Array.from({length: 8}, (_, i) => [0, 1 + i, 1 + ((i + 1) % 8)]).flat());
    small.computeVertexNormals();
    // 叶子先聚成小簇，小簇再聚成一团，每团自己轻轻地摇。受光按簇的圆面算，不按每片叶子算，树冠才是一团团的，不是一堆碎片
    const clumps = CLUMPS.map(([at, [w, h, d]], k) => {
      const [tufts, each] = [at[2] > 3 ? 14 : 40, 38];
      const ball = () => { const [a, up] = [spread(0, Math.PI * 2), spread(-1, 1)]; const ring = Math.sqrt(1 - up * up); return [Math.sin(a) * ring, up, Math.cos(a) * ring] as V3; };
      const leaves = Array.from({length: tufts}, (_, i) => {
        const [side, r, wide] = i % 4 ? [ball(), spread(0.62, 1), spread(0.24, 0.4)] : [ball(), spread(0.1, 0.45), 0.45];   // 四簇里有一簇在里头，叶子大一点、暗一点，把缝填上
        const heart: V3 = [side[0] * r * w, side[1] * r * h, side[2] * r * d];
        return Array.from({length: each}, () => {
          const [off, far] = [ball(), spread(0.1, 1) ** 0.45];
          const spot = add(heart, [off[0] * far * wide, off[1] * far * wide * 0.75, off[2] * far * wide]);
          const facing = new three.Vector3(off[0] + side[0] * 0.8, off[1] + side[1] * 0.8 + 0.25, off[2] + side[2] * 0.8).normalize();
          return {spot, big: i % 4 ? 1 : 1.5, pick: [(0.25 + 0.75 * far * far) * (0.2 + 0.8 * r) * spread(0.7, 1.15), facing.x, facing.y, facing.z]};
        });
      }).flat();
      const one = createSolids(stage, {
        geometry: small.clone(), count: leaves.length, pick: i => leaves[i]!.pick, thin: true, color: hex('#668838'), roughness: 1, through: [0.16, 0.2, 0.03],
        surface: 'n = normalize(n*.35 + vPick.yzw); albedo *= mix(vec3(.5, .72, .66), vec3(1.2, 1.08, .74), .5 + .5*n.y)*vPick.x; through *= vPick.x;',
      });
      leaves.forEach(({spot, big}, i) => { const size = big * spread(0.1, 0.17); one.place(i, spot, [size, size, size], [spread(0.6, 2.6), spread(0, 6.3), spread(-0.6, 0.6)]); });
      one.mesh.position.set(...at);
      return {one, at, k};
    });
    small.dispose();
    const fallen = createSolids(stage, {geometry: leaf.clone(), count: 9, thin: true, color: hex('#9aa83a'), roughness: 0.7});
    // 秋千：绳子、座板和人都放进一个 Group，只转这个 Group
    const swing = new three.Group();
    swing.position.set(...HOOK);
    const ropes = set({geometry: new three.CylinderGeometry(0.014, 0.014, ROPE, 10).translate(0, -ROPE / 2, 0), color: hex('#b59a6a'), roughness: 1}, [[-0.19, 0, 0.05]], [[0.19, 0, 0.05]]);
    const board = set({geometry: box, ...wood({color: hex('#a8713f'), scale: 3})}, [[0, -ROPE, 0.03], [0.46, 0.035, 0.2]]);
    const knots = set({geometry: new three.TorusGeometry(0.135, 0.017, 10, 40), color: hex('#b59a6a'), roughness: 1}, ...[-1, 1].flatMap(side => [-0.02, 0.02].map((off): [V3, V3, V3] => [add(HOOK, [(side * 0.17 + off) * 0.9, -(side * 0.17 + off) * 0.42, 0]), [1, 1, 1], [-1.15, -1.05, 0]])));
    const [rider, gran] = [createActor(stage, BOY), createActor(stage, GRAN)];
    const seat = new three.Group();
    seat.position.y = -ROPE - SEAT + 0.018;
    seat.add(rider.group);
    swing.add(ropes.mesh, board.mesh, seat);
    // 竹椅：坐面、四条腿、靠背，跟着奶奶坐的方向摆
    const chair = new three.Group();
    chair.position.set(STOOL[0], 0, STOOL[2]);
    chair.rotation.y = (-32 * Math.PI) / 180;
    const cane = set({geometry: box, ...wood({color: hex('#b98d4c'), scale: 3, along: 'y'})}, [[0, STOOL[1] - 0.02, -0.02], [0.44, 0.04, 0.4]],
      ...[-0.2, 0.2].flatMap((x): [V3, V3, V3?][] => [[[x, 0.16, 0.16], [0.035, 0.32, 0.035]], [[x, 0.45, -0.22], [0.035, 0.9, 0.035], [-0.08, 0, 0]]]),
      ...[0.5, 0.64, 0.78, 0.88].map((y): [V3, V3] => [[0, y, -0.225 - (y - 0.45) * 0.08], [0.42, 0.035, 0.02]]));
    chair.add(cane.mesh);
    const fan = createSolids(stage, {geometry: new three.CircleGeometry(0.17, 40).scale(1, 0.92, 1).translate(0, 0.27, 0), thin: true, through: [0.2, 0.15, 0.07], color: hex('#d9bd7f'), roughness: 0.9, surface: 'albedo *= .7 + .4*stripe(atan(vLocal.x, vLocal.y + .02)*14., .5);'});
    const stick = createSolids(stage, {geometry: new three.CylinderGeometry(0.012, 0.012, 0.36, 12).translate(0, 0.03, 0), color: hex('#a98a52')});
    for (const one of [fan, stick]) one.mesh.matrixAutoUpdate = false;
    const bunch = (many: number, low: number, high: number, small: number, big: number) => POTS.flatMap(at => Array.from({length: many}, (): [V3, V3, V3] => {
      const [size, a] = [spread(small, big), spread(0, 6)];
      return [add(at, [spread(0, 0.2) * Math.sin(a), spread(low, high), spread(0, 0.2) * Math.cos(a)]), [size, size, size], [spread(0.2, 1.4), a, 0]];
    }));
    const greens = set({geometry: leaf, thin: true, color: hex('#3d6a30'), roughness: 0.9, surface: 'albedo *= .5 + vPick.x;'}, ...bunch(34, 0.28, 0.6, 0.16, 0.28));
    const flowers = set({geometry: new three.IcosahedronGeometry(1, 2), color: hex('#e8573a'), roughness: 0.8, surface: 'albedo *= .7 + .6*vPick.x;'}, ...bunch(9, 0.5, 0.78, 0.035, 0.06));
    solid.push(...clumps.map(({one}) => one), ropes, knots, board, cane, fan, stick, greens, flowers);
    moving.push(fallen);
    people.push(rider, gran);
    objects.push(swing, chair, gran.group, fallen.mesh, ...[...clumps.map(({one}) => one), knots, fan, stick, greens, flowers].map(one => one.mesh));
    act = (path, t) => {
      for (const {one, at, k} of clumps) {
        one.mesh.position.set(at[0] + 0.03 * Math.sin(t * 1.3 + k), at[1] + 0.025 * Math.sin(t * 1.7 + k * 2), at[2]);
        one.mesh.rotation.set(0.035 * Math.sin(t * 1.1 + k * 1.7), 0, 0.045 * Math.sin(t * 1.5 + k * 0.9));
      }
      for (let i = 0; i < 9; i += 1) {
        const fall = (t * 0.11 + i * 0.37) % 1; // 落叶一直在飘，落到地上的那片正好换成刚离枝的一片
        fallen.place(i, [((i * 1.93) % 6) - 3 + 0.35 * Math.sin(t * 1.4 + i), 4 * (1 - fall), ((i * 0.77) % 2) - 0.2], [0.17, 0.17, 0.17], [t * 1.3 + i, t * 0.9 + i * 2, 0.6 * Math.sin(t * 2 + i)]);
      }
      fallen.commit();
      swing.rotation.set(-swingAt(t), 0.62, 0, 'YXZ');
      rider.pose(path.rider(t));
      gran.pose(path.gran(t));
      carry(stage, 'fan', FAN, [[gran, path.gran]])(t, fan.mesh.matrix);
      stick.mesh.matrix.copy(fan.mesh.matrix);
    };
  } else {
    const alone = createActor(stage, BOY);
    // 掉在地上的秋千板和一截绳子
    const board = set({geometry: box, ...wood({color: hex('#a8713f'), scale: 3})}, [[-0.95, 0.03, 0.55], [0.46, 0.035, 0.2], [0, 0.5, 0.04]]);
    const coil = new three.CatmullRomCurve3(Array.from({length: 26}, (_, i) => new three.Vector3(-1.1 - 0.17 * Math.cos(i * 0.62) * (1 + i * 0.02) - i * 0.012, 0.02 + i * 0.0012, 0.62 + 0.13 * Math.sin(i * 0.62) * (1 + i * 0.02))));
    const rope = set({geometry: new three.TubeGeometry(coil, 200, 0.014, 10), color: hex('#b59a6a'), roughness: 1}, [[0, 0, 0]]);
    solid.push(board, rope);
    people.push(alone);
    objects.push(alone.group, board.mesh, rope.mesh);
    act = (path, t) => alone.pose(path.alone(t));
  }
  const bodies = people.flatMap(one => one.parts);
  const shadow = createShadow(stage, [...solid, ...bodies], {center: [-0.6, 2.2, -0.8], reach: 6.8, size: 3072, soft: 0.02});
  shadow.cover(ground, grass, ...solid, ...moving, ...bodies);
  objects.push(shadow.mesh, wall.mesh, tiles.mesh, gate.mesh, pots.mesh, hills.mesh, tree.mesh);
  return {
    objects,
    update(path: Yard, t: number) { act(path, t); shadow.refresh(); },
    dispose() { for (const part of [sky, ground, grass, hills, shadow, ...solid, ...moving, ...people]) part.dispose(); },
  };
}

export const world: World<Yard> = {
  story: {
    title: '院子里的老树', description: '一张画从中间撕开：同一个院子，有树的一半和没有树的一半。',
    beats: [
      {id: 'whole', seconds: 1.4, label: '老树下，孩子荡秋千'},
      {id: 'tear', seconds: 2.2, label: '从中间撕开'},
      {id: 'rest', seconds: 0.7, label: '两边停稳'},
      {id: 'without', seconds: 2.2, label: '推过去，看没有树的院子'},
      {id: 'with', seconds: 2.8, label: '推回来，树还在'},
    ],
    words: {}, narration: [],
    sound: {
      layers: [{kind: 'stream', from: ['whole', 0], to: ['tear', 0.7], gain: 0.9}, {kind: 'air', from: ['tear', 0.4], to: ['with', 0.3], gain: 2}, {kind: 'stream', from: ['with', 0.05], to: ['with', 1], gain: 0.9}],
      hits: [
        {kind: 'crease', at: ['tear', 0.7], gain: 0.7}, {kind: 'fold', at: ['tear', 0.74], gain: 0.8}, {kind: 'whoosh', at: ['tear', 0.84], gain: 0.9},   // 撕到底，右半张抖一下甩出去
        ...([['without', 0.1], ['without', 0.3], ['with', 0.12], ['with', 0.32]] as const).map(at => ({kind: 'fold' as const, at, gain: 0.35})),
      ],
      sprinkles: [...SHREDS.map(([from, to, perSecond, gain]) => ({kind: 'rip' as const, from: ['tear', from] as const, to: ['tear', to] as const, perSecond, gain})), {kind: 'ticks', from: ['whole', 0], to: ['tear', 0.5], perSecond: 16, gain: 0.7}, {kind: 'ticks', from: ['with', 0.1], to: ['with', 1], perSecond: 16, gain: 0.7}],
      pads: [{from: ['whole', 0], to: ['tear', 0.4], notes: [196, 293.66, 392], gain: 1.6}, {from: ['rest', 0], to: ['with', 0.2], notes: [174.61, 261.63], gain: 1.6}, {from: ['with', 0], to: ['with', 1], notes: [196, 293.66, 493.88], gain: 2}],
    },
  },
  air, createPath,
  look: cinema({grade: {...studio, bloom: 0.12, contrast: 1.12, saturation: 1.02}, air}),

  build(stage) {
    const old = createPicture(stage, air);
    const [before, after] = [yard(old.stage, true), yard(stage, false)];
    const paper = createPaper(stage, old.texture, {rip: true});
    old.add(...before.objects, paper.mask);
    return {
      objects: [old.mesh, ...paper.objects, ...after.objects],
      update(path, t) {
        const pose = path.cameraAt(t);
        const push = Math.abs(path.edge(t + 0.03) - path.edge(t - 0.03)) / 0.06; // 推得越快，撕口翘得越高
        before.update(path, t);
        old.shoot(pose, day, t);
        after.update(path, t);
        paper.cover(pose);
        paper.shape({rip: path.rip(t), edge: path.edge(t), lift: mix(0.03, 0.055, ease(0, 1.5, push))});
      },
      resize(width, height) {
        old.resize(width, height);
        paper.resize(width, height);
      },
      dispose() { for (const part of [old, before, after, paper]) part.dispose(); },
    };
  },
};
