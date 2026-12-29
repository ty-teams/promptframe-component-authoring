/**
 * 茶汽和云：窗边一杯热茶，镜头跟着白汽往上升，一团一团从身边过；汽散开，跟前那几团已经是山谷里的云，云退下去，露出清晨的茶山。
 *
 * 什么题目用它：东西和它的来处，眼前和远方，睡着和醒来。适合要喘一口气的地方；要快、要狠的地方别用。
 * 没有换的那一下：茶桌就摆在山边上，云一直都在桌子外头，只是一开头虚着。茶汽和云长得一样，近的走了，眼睛自然落到远的上面。
 * 亮点各管各的，只要其中一样就拿那一段：
 *   跟着汽往上走   RISE：镜头每一刻在哪、往哪看、看清多远的东西
 *   汽和云        weather：桌上的汽是 plumes，山谷里的云是 layer，都由 stage/billow.ts 画。汽要从镜头旁边过，别迎面盖上来，满屏一片白等于断了
 *   云退下去       TIDE：云顶每一刻多高
 *   茶山、茶桌     createHills、createTable，各拿各的
 */
import {createBillow, type Billow} from '../../stage/billow';
import {cinema, studio} from '../../stage/cinema';
import {add, curve, hex, seededRandom, softEase, type V3} from '../../stage/maths';
import {createSky} from '../../stage/sky';
import {createShadow, createSolids, type Solids} from '../../stage/solids';
import {clay, lacquer, velvet, wood, woven} from '../../stage/surfaces';
import {sunAt, type Timeline} from '../../stage/timeline';
import type {AirSettings, Light, Path, Stage, World} from '../../stage/types';

const RAD = Math.PI / 180;
/** 桌上按茶杯的大小写，一个单位十二厘米半；茶山按米写，摆的时候放大 METRE 倍。桌子在茶山的哪一处（米） */
const METRE = 8, TERRACE: V3 = [2, 10, 34];
/** 一路经过哪里：眼睛在哪（桌上的单位，杯子在原点），往右、往上看多少度，视角，看清多远的东西，虚多少。不写第几秒，快慢在 climb */
const RISE: [eye: V3, yaw: number, pitch: number, fov: number, sharp: number, blur: number][] = [
  [[0.6, 1.5, 4.3], -8, -12, 33, 4.2, 0.5],
  [[0.35, 1.8, 3.9], -5, -10, 34, 3.9, 0.5],
  [[-1.9, 3.9, 3.5], 2, -5, 38, 3.8, 0.3],
  [[-4.6, 9.5, 1.6], 3, -5, 42, 30, 0.15],
  [[-6.3, 16, -4.6], 2.7, -6.2, 42, 120, 0.05],
  [[-8.6, 30, -15], 2, -9, 42, 400, 0],
  [[-12, 52, -33], 1, -13, 40, 400, 0],
];
/** 从桌上到山顶，高度差三十多倍，照倍数升才匀：桌边慢，越高越快。一口气升完，没有一站一站的顿；到了还在慢慢升。lasts 是升几秒 */
const CLIMB = {early: 0.7, lasts: 9.6, drift: 0.006};
const climb = (t: number) => (1 - CLIMB.drift * CLIMB.lasts) * softEase(-CLIMB.early, CLIMB.lasts - CLIMB.early, t) + CLIMB.drift * t;
/** 第几秒，云顶在山谷里多高（米）。桌子在十米 */
const TIDE: [at: number, top: number][] = [[0, 8.4], [4.2, 8.2], [7, 7.3], [9, 7.1]];

const light: Light = {sun: sunAt(13, -38), sunColor: [5, 3.1, 1.6], zenith: [0.06, 0.12, 0.25], horizon: [0.6, 0.48, 0.38], glow: [1.2, 0.62, 0.24], fog: 0};
const air: AirSettings = {haze: 0.005 / METRE, veil: 0.6, disc: 0, stars: 0};

type Tea = Path & {weather(t: number): Billow; sharp(t: number): {distance: number; blur: number}};
const createPath = (timeline: Timeline): Tea => {
  const [low, high] = [RISE[0]![0][1], RISE[RISE.length - 1]![0][1]], at = RISE.map(([[, y]]) => Math.log(y / low) / Math.log(high / low)), line = (pick: (row: (typeof RISE)[number]) => number) => curve(at, RISE.map(pick));
  const [x, z, yaw, pitch, fov, blur, far] = [line(row => row[0][0]), line(row => row[0][2]), line(row => row[1]), line(row => row[2]), line(row => row[3]), line(row => row[5]), line(row => Math.log(row[4]))];
  const top = curve(TIDE.map(row => row[0]), TIDE.map(row => row[1]));
  return {
    timeline, lightAt: () => light, subjectAt: () => [0, 0.5, 0], sharp: t => ({distance: Math.exp(far(climb(t))), blur: blur(climb(t))}),
    cameraAt(t) {
      const k = climb(t), eye: V3 = [x(k), low * (high / low) ** k, z(k)], a = yaw(climb(t - 0.25)) * RAD, b = pitch(climb(t - 0.25)) * RAD;      // 身子先动，眼睛跟上，焦距最后
      return {eye, look: add(eye, [Math.sin(a) * Math.cos(b) * 10, Math.sin(b) * 10, -Math.cos(a) * Math.cos(b) * 10]), up: [0, 1, 0], fov: fov(climb(t - 0.5)), near: 0.1, far: 12000};
    },
    weather: t => ({
      wind: [0.12, 0, 0.1],
      layer: {bottom: -TERRACE[1] * METRE - 480, top: (top(t) - TERRACE[1]) * METRE, cover: 1.2, puff: 5 * METRE, shift: [40, 12]},
      plumes: [
        {from: [0, 0.68, 0], since: -20, width: 0.07, rise: 0.95, spread: 0.22, tint: [0.93, 1, 1.12], fade: 1.8, dense: 0.08},                                                         // 杯口一直冒着的
        {from: [0.05, 0.66, -0.05], since: 0.4, width: 0.22, rise: 3.6, spread: 0.42, tint: [0.93, 1, 1.12], fade: 9, dense: 0.075},                                            // 越冒越大，镜头跟着它升
      ],
    }),
  };
};

export const world: World<Tea> = {
  story: {
    title: '一杯茶的来处', description: '镜头跟着热茶的白汽往上升，汽散开是山谷里的云，云退下去露出清晨的茶山。',
    beats: [{id: 'cup', seconds: 2.6, label: '一杯热茶，跟着白汽往上升'}, {id: 'steam', seconds: 1.6, label: '汽一团团从身边过'}, {id: 'hill', seconds: 4.8, label: '是山谷里的云，云退下去，茶山露出来'}],
    words: {}, narration: [],
    sound: {
      spaces: [{from: ['cup', 0], kind: 'field'}],
      layers: [{kind: 'air', from: ['cup', 0], to: ['cup', 1], gain: 0.5}, {kind: 'wind', from: ['cup', 0.45], to: ['hill', 0.6], gain: 0.7}, {kind: 'air', from: ['steam', 0.5], to: ['hill', 1], gain: 0.6}],
      hits: [{kind: 'drop', at: ['cup', 0.12], gain: 0.5}, {kind: 'whoosh', at: ['steam', 0], gain: 0.4}, {kind: 'chime', at: ['hill', 0.2], gain: 0.4}],
      sprinkles: [{kind: 'sparkle', from: ['hill', 0.3], to: ['hill', 1], perSecond: 3, gain: 0.2}],
      pads: [{from: ['cup', 0.2], to: ['hill', 1], notes: [146.8, 220, 293.7, 370], gain: 0.55}],
    },
  },
  air, createPath,
  look: cinema<Tea>({
    grade: {...studio, bloomFrom: 1.4, bloom: 0.26, contrast: 1.1, vignette: 0.24, saturation: 1.06}, air,
    extras: stage => ({volume: createBillow<Tea>(stage, (path, t) => path.weather(t), {plumes: 2, bursts: 1}), focus: (path, t) => path.sharp(t)}),
  }),
  build(stage) {
    const sky = createSky(stage.three, stage.noise, stage.air), table = createTable(stage), hills = createHills(stage);
    hills.group.scale.setScalar(METRE);
    hills.group.position.set(...TERRACE.map(v => -v * METRE) as V3);
    // 桌子和茶山差得远，影子各算各的
    const near = createShadow(stage, table.parts, {center: [0, 0.4, 0], reach: 4, size: 1536, soft: 0.03}), wide = createShadow(stage, hills.parts, {center: [-TERRACE[0] * METRE, -60, (-12 - TERRACE[2]) * METRE], reach: 42 * METRE, size: 2048, soft: 0.01});
    near.cover(...table.parts);
    wide.cover(...hills.parts);
    return {
      objects: [near.mesh, wide.mesh, sky.mesh, table.group, hills.group],
      update() { near.refresh(); wide.refresh(); },
      dispose() { for (const part of [...table.parts, ...hills.parts, sky, near, wide]) part.dispose(); },
    };
  },
};

/** 一处布景：put 摆东西。grown 是整处放大了多少倍，花纹和坑洼跟着放大 */
function corner(stage: Stage, grown = 1) {
  const {three} = stage, group = new three.Group(), parts: Solids[] = [], random = seededRandom(stage.seed);
  return {
    three, group, parts, random,
    put(matter: Parameters<typeof createSolids>[1], ...spots: [at: V3, size?: V3, turn?: V3][]) {
      const big = grown === 1 ? {} : {declare: `${matter.declare ?? ''} vec3 fine_(vec3 n, vec3 p, float h){ return bumped(n, p, h*${grown.toFixed(1)}); }`, surface: matter.surface?.replace(/bumped\(/g, 'fine_(').replace(/vWorld\*/g, `vWorld/${grown.toFixed(1)}*`)};
      const part = createSolids(stage, {...matter, ...big, count: Math.max(1, spots.length)});
      spots.forEach((spot, i) => part.place(i, ...spot));
      part.commit();
      group.add(part.mesh);
      parts.push(part);
      return part;
    },
    lathe: (points: [number, number][], smooth = 60) => new three.LatheGeometry(new three.SplineCurve(points.map(p => new three.Vector2(...p))).getPoints(smooth), 128),
    tube: (points: V3[], thick: number) => new three.TubeGeometry(new three.CatmullRomCurve3(points.map(p => new three.Vector3(...p))), 60, thick, 20),
  };
}

// ---------------------------------------------------------------- 茶桌：青瓷杯、紫砂壶、一撮茶叶
function createTable(stage: Stage) {
  const {three, group, parts, random, put, lathe, tube} = corner(stage);
  const celadon = lacquer({color: hex('#8fb5a0'), scale: 1.4});
  put({geometry: new three.BoxGeometry(12, 0.3, 7), ...wood({color: hex('#54321d'), scale: 0.7})}, [[0, -0.155, -0.6]]);
  put({geometry: new three.BoxGeometry(2.9, 0.014, 5.4), ...woven({color: hex('#38505a'), scale: 0.9})}, [[-0.1, 0.002, 0], [1, 1, 1], [0, 0.16, 0]]);
  put({geometry: lathe([[0, 0.07], [0.2, 0.07], [0.235, 0.075], [0.25, 0.12], [0.33, 0.2], [0.47, 0.42], [0.53, 0.66], [0.56, 0.72], [0.555, 0.745], [0.535, 0.755], [0.515, 0.742], [0.5, 0.66], [0.44, 0.43], [0.3, 0.22], [0, 0.17]], 120), thin: true, ...celadon}, [[0, 0, 0]]);
  put({geometry: lathe([[0, 0.012], [0.3, 0.012], [0.34, 0.03], [0.6, 0.075], [0.74, 0.13], [0.735, 0.145], [0.58, 0.095], [0.3, 0.06], [0, 0.055]], 90), ...celadon}, [[0, 0, 0]]);
  put({geometry: new three.CircleGeometry(0.498, 96).rotateX(-Math.PI / 2), color: hex('#6d7a1c'), roughness: 0.09, surface: `
    float r = length(vLocal.xz); albedo = mix(albedo*.8, vec3(.42, .43, .1), smoothstep(.3, .51, r));
    n = normalize(n + vec3(vLocal.x, 0., vLocal.z)/max(r, .01)*.05*sin(r*34. - uTime*3.4)*smoothstep(.0, .2, r));`}, [[0, 0.655, 0]]);
  // 紫砂壶
  const purple = clay({color: hex('#6b3322'), scale: 1.6});
  put({geometry: lathe([[0, 0], [0.42, 0], [0.5, 0.03], [0.74, 0.3], [0.78, 0.55], [0.62, 0.86], [0.4, 0.98], [0.37, 1], [0.37, 1.03], [0.3, 1.08], [0.1, 1.13], [0.06, 1.15], [0.06, 1.18], [0.11, 1.24], [0.08, 1.31], [0, 1.33]], 160), ...purple, roughness: 0.5}, [[-1.55, 0, -1.25]]);
  [tube([[0.6, 0.4, 0], [0.9, 0.52, 0], [1.02, 0.78, 0], [1.2, 0.95, 0]], 0.09), tube([[-0.6, 0.78, 0], [-0.98, 0.95, 0], [-1.16, 0.62, 0], [-0.98, 0.28, 0], [-0.68, 0.27, 0]], 0.065)]
    .forEach(geometry => put({geometry, ...purple, roughness: 0.5}, [[-1.55, 0, -1.25], [1, 1, 1], [0, -0.45, 0]]));
  const leafShape = new three.SphereGeometry(1, 24, 12).scale(0.13, 0.012, 0.032);
  put({geometry: leafShape, ...velvet({color: hex('#33471f'), scale: 3})}, ...Array.from({length: 26}, (): [V3, V3, V3] => { const [a, r] = [random() * 6.28, 0.42 * Math.sqrt(random())]; return [[1.55 + Math.cos(a) * r, 0.03 + 0.05 * random() * (1 - r), 0.35 + Math.sin(a) * r], [0.7 + random() * 0.6, 1, 0.8 + random() * 0.5], [random() * 0.4 - 0.2, random() * 6.28, random() * 0.4 - 0.2]]; }));
  return {group, parts};
}

// ---------------------------------------------------------------- 茶山：茶垄顺着等高线绕，垄的位置跟着高度算，所以坡陡的地方密、平的地方疏
function createHills(stage: Stage) {
  const {three, group, parts, random, put, lathe} = corner(stage, METRE);
  const mounds: [x: number, z: number, wide: number, tall: number][] = [[-20, -10, 17, 11], [17, -16, 15, 9.5], [-4, -42, 22, 14], [36, -46, 24, 17], [-46, -40, 26, 19], [8, 10, 12, 5], [-22, 18, 13, 5.5], [60, -90, 36, 27], [-12, -100, 40, 26], [-78, -96, 40, 32], [30, 12, 14, 5]];
  const slope = (x: number, z: number) => {
    let sum = 0;
    for (const [cx, cz, wide, tall] of mounds) sum += tall * Math.exp(-(((x - cx) / wide) ** 2 + ((z - cz) / (wide * 0.8)) ** 2) * (1 + 0.18 * Math.sin(Math.atan2(z - cz, x - cx) * 3 + cx)));
    return sum + 0.5 * Math.sin(x * 0.13 + 1.7 * Math.sin(z * 0.07)) + 0.4 * Math.sin(z * 0.17 + x * 0.05);
  };
  const ROW = 1.18;
  const ridge = (h: number) => { const u = Math.abs((((h * ROW) % 1) + 1) % 1 - 0.5) * 2; return Math.sqrt(Math.max(0, 1 - (u / 0.8) ** 4)); };   // 1 在垄顶，0 在垄沟
  const land = new three.PlaneGeometry(190, 150, 620, 520).rotateX(-Math.PI / 2).translate(0, 0, -44);
  const spots = land.getAttribute('position');
  const rows = new Float32Array(spots.count);
  for (let i = 0; i < spots.count; i += 1) {
    const h = slope(spots.getX(i), spots.getZ(i));
    rows[i] = h * ROW;
    spots.setY(i, h + 0.62 * ridge(h));
  }
  land.setAttribute('aRow', new three.Float32BufferAttribute(rows, 1));
  land.computeVertexNormals();
  put({
    geometry: land, color: [0.1, 0.2, 0.03], roughness: 0.8, declare: 'float row_(float r){ return abs(fract(r) - .5)*2.; }',
    surface: /* glsl */ `{
      vec4 wide = noiseOn(vWorld*.03, vec3(0., 1., 0.)), leaf = noiseOn(vWorld*.5, n), tip = noiseOn(vWorld*1.7, n);
      float u = row_(vRow), top = 1. - smoothstep(.45, .8, u), clump = leaf.g*.55 + tip.b*.6;
      vec3 deep = vec3(.012, .035, .01), fresh = mix(vec3(.1, .2, .022), vec3(.24, .33, .05), smoothstep(.35, .7, wide.r));
      albedo = mix(vec3(.07, .05, .03), mix(deep, fresh, smoothstep(.35, .8, clump*.8 + top*.35)), 1. - smoothstep(.74, .84, u));   // 垄顶是新芽，侧面深，沟里露着土
      n = bumped(bumped(n, vWorld*.5, .34), vWorld*1.7, .11);
      glow = fresh*uSunColor*.16*pow(max(dot(normalize(vWorld - cameraPosition), uSun), 0.), 3.)*top*smoothstep(.45, .7, clump);   // 逆光的嫩叶透亮
    }`,
  }, [[0, 0, 0]]);

  // 采茶的人、几户人家、几棵树
  const on = (x: number, z: number, up = 0): V3 => [x, slope(x, z) + up, z];
  const PICKERS: [number, number][] = [[-9.5, 2.2], [-8.1, 2.6], [-12.4, 0.4], [9.6, -4.4], [11.2, -3.9]];
  put({geometry: lathe([[0, 0], [0.2, 0], [0.25, 0.3], [0.2, 0.75], [0.09, 0.95], [0, 0.98]], 20), color: [1, 1, 1], roughness: 0.9, pick: i => [...hex(['#b5432f', '#2f5f8a', '#d8d2c0', '#c78a2c', '#7a3b62'][i % 5]!), 0], surface: 'albedo = vPick.rgb;'}, ...PICKERS.map(([x, z], i): [V3, V3, V3] => [on(x, z, 0.35), [1, 1, 1], [0.35, i, 0]]));
  put({geometry: new three.ConeGeometry(0.42, 0.26, 32), color: hex('#d9b878'), roughness: 0.9}, ...PICKERS.map(([x, z], i): [V3, V3, V3] => [add(on(x, z, 1.42), [0.33 * Math.sin(i), 0, 0.33 * Math.cos(i)]), [1, 1, 1], [0.3, i, 0]]));
  const HOMES: [number, number, number, number][] = [[1.5, -14, 4.2, 0.3], [6, -18.5, 3.6, -0.2], [-2.6, -19.5, 3.4, 0.6]];
  put({
    geometry: new three.BoxGeometry(1, 1, 1), color: hex('#dcd6c6'), roughness: 0.95,
    surface: /* glsl */ `{
      vec2 q = abs(vLocal.z) > .499 ? vLocal.xy : vLocal.zy; float hole = step(abs(q.x), .075)*step(q.y, .08) + step(abs(abs(q.x) - .3), .07)*step(abs(q.y - .12), .085);
      albedo *= mix(.72, 1.05, noiseOn(vWorld*.35, n).r)*mix(.7, 1., smoothstep(-.5, -.1, vLocal.y)); albedo = mix(albedo, vec3(.05, .035, .025), min(hole, 1.)); glow = vec3(1.5, .72, .25)*min(hole, 1.)*step(-.1, q.y);   // 窗里还亮着灯
    }`,
  }, ...HOMES.map(([x, z, w, turn]): [V3, V3, V3] => [on(x, z, 1.3), [w, 3.4, w * 0.7], [0, turn, 0]]));
  const gable = new three.CylinderGeometry(0.58, 0.58, 1, 3, 1).rotateZ(Math.PI / 2).rotateX(-Math.PI / 2).scale(1, 0.72, 1);
  gable.computeVertexNormals();
  put({geometry: gable, color: hex('#2c2f33'), roughness: 0.8, surface: 'albedo *= .6 + .6*stripe(vLocal.x*14., .5);'}, ...HOMES.map(([x, z, w, turn]): [V3, V3, V3] => [on(x, z, 3 + w * 0.12), [w * 1.16, w * 0.62, w * 0.94], [0, turn, 0]]));
  const crown = new three.IcosahedronGeometry(1, 12);
  const bumps = crown.getAttribute('position');
  for (let i = 0; i < bumps.count; i += 1) { const [x, y, z] = [bumps.getX(i), bumps.getY(i), bumps.getZ(i)]; const k = 1 + 0.13 * Math.sin(x * 5 + 1) * Math.sin(y * 6) + 0.1 * Math.sin(z * 7 + x * 4) + 0.05 * Math.sin(y * 15 + z * 13); bumps.setXYZ(i, x * k, y * k, z * k); }
  crown.computeVertexNormals();
  put({geometry: crown, color: hex('#2f4a1c'), roughness: 0.9, surface: /* glsl */ `{
    vec4 leaf = noiseOn(vWorld*.42, n), tip = noiseOn(vWorld*1.4, n); float clump = leaf.g*.6 + tip.b*.5;
    albedo *= mix(.25, 1.9, smoothstep(.35, .8, clump)); n = bumped(bumped(n, vWorld*.42, .6), vWorld*1.4, .2);
  }`}, ...Array.from({length: 34}, (_, i): [V3, V3, V3] => {
    const [x, z] = i < 9 ? [-7 + i * 2.3 + random(), -23 - 3 * random()] : [(random() - 0.5) * 150, -55 - 60 * random()];
    const size = 1.5 + 1.3 * random();
    return [on(x, z, size * 0.9), [size, size * 1.25, size], [0, i, 0]];
  }));
  return {group, parts};
}
