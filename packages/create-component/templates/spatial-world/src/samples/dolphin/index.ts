/**
 * 换一口气：三条海豚跳起来，扎进水里，贴着珊瑚穿过鱼群，抬头看见水面上的太阳，一口气冲出去，再落回海里。
 * 镜头是第四条海豚：贴在旁边一起跳、一起入水、一起冲出来，进出水面都不切，靠水花盖住镜头那一下。
 *
 * 适合：海洋、动物、自由、一口气憋到头再松开；要在水上水下两个世界之间来回的题材。
 * 别用：讲身体构造（要停下来剖开看）、讲数据和步骤；屋里和城里的事。
 *
 * 几个亮点，都能单独拿走：
 *   水上水下不断开      stage/underwater.ts 的 createUnderwater 和 createSplash，水面用 sea.ts 写 under: true
 *   跟着跳、跟着扎      stage/flight.ts。ROUTE 里跳起来的两段是照重力算的抛物线，seats 决定从哪边看：要看脸就把第三个数写成零或者负的，镜头跑到它前面回头看
 *   会弯身子的海豚      dolphin/dolphin.ts 一个文件，脸和皮怎么才像，开头写着
 *   让开的鱼群         school 和 update 里 push 那几行：谁冲过来就往外让，过去了再合拢
 *   珊瑚礁            reef 四种：鹿角、脑纹、桌面、海扇
 */
import {createBillow, type Billow} from '../../stage/billow';
import {cinema, studio} from '../../stage/cinema';
import {createFlight, type Flight} from '../../stage/flight';
import {add, curve, ease, hex, mix, scale, seededRandom, type V3} from '../../stage/maths';
import {createSea, createSwell} from '../../stage/sea';
import {createSky} from '../../stage/sky';
import {createShadow, createSolids, type Solids} from '../../stage/solids';
import {hourLight, type Timeline} from '../../stage/timeline';
import {createSplash, createUnderwater, crossings, SUNK_GLSL} from '../../stage/underwater';
import type {Moment, Path, World} from '../../stage/types';
import {createDolphin, loft, LONG} from './dolphin';

type Put = (matter: Parameters<typeof createSolids>[1], ...spots: [at: V3, size?: V3, turn?: V3][]) => Solids;

const swell = createSwell({height: 0.3, from: 140});
// ------------------------------------------------------------ 路线：第几秒在哪。水上两段是抛出去的弧线，按 9.8 的重力
const leap = (from: number, up: number, z: number): [number, V3][] => [0, 0.25, 0.5, 0.75, 1].map(u => { const t = (u * 2 * up) / 9.8; return [from + t, [0, up * t - 4.9 * t * t, z - 8.6 * t]]; });
const ROUTE: [number, V3][] = [
  ...leap(-0.33, 6.7, 2.84),
  [1.5, [0.2, -2.6, -12.7]], [2.1, [0.7, -4.9, -17.6]], [2.8, [0.6, -6.4, -23]], [3.5, [-0.4, -6.3, -28.4]], [4.15, [-0.7, -4.6, -33.6]], [4.65, [-0.2, -2.2, -37.8]],
  ...leap(5, 7.9, -41),
  [7, [0, -2.5, -57.9]], [7.6, [-0.6, -4.3, -62.6]], [8.6, [-3, -5, -70]],
];

// ------------------------------------------------------------ 海底和岸：中间一道浅沟，两边是珊瑚礁，左边一直升成海岛
const lattice = (() => { const random = seededRandom(41); return Array.from({length: 4096}, random); })();
const value = (x: number, y: number) => {
  const [i, j] = [Math.floor(x), Math.floor(y)], [u, v] = [ease(0, 1, x - i), ease(0, 1, y - j)];
  const at = (a: number, b: number) => lattice[(a & 63) * 64 + (b & 63)]!;
  return mix(mix(at(i, j), at(i + 1, j), u), mix(at(i, j + 1), at(i + 1, j + 1), u), v);
};
const rough = (x: number, y: number) => value(x, y) * 0.55 + value(x * 2.1 + 5, y * 2.1) * 0.28 + value(x * 4.3, y * 4.3 + 9) * 0.17;
const seabedAt = (x: number, z: number) => {
  const side = Math.abs(x + 2 * Math.sin(z / 17)), mound = rough(x / 9 + 3, z / 9);
  const reef = -10.6 + 4.6 * ease(3, 15, side) * (0.35 + 1.1 * mound) + 1.4 * mound;
  const shore = ease(-55, -190, x) * ease(130, 20, Math.abs(z + 130) - 90);
  return reef + shore * (13 + 74 * rough(x / 70, z / 70 + 4) ** 1.5 * ease(-95, -250, x));
};

type Swim = Path & {flight: Flight; sunk(t: number): number; weather(t: number): Billow};
const createPath = (timeline: Timeline): Swim => {
  const pace = timeline.total / 8.6;
  const flight = createFlight({
    size: LONG, gravity: 80, fov: 50, hold: [0, 0], route: ROUTE.map(([t, at]) => [t * pace, at]), ground: seabedAt,   // 海豚不翻身，gravity 写大，背就一直朝上
    // 要看脸的时候跑到侧前面，进出水面那几下收到身后，正好从它溅起来的水花里钻过去
    seats: ([[0, [1.25, 0.1, -0.4]], [0.5, [1.05, 0.16, 0.15]], [1.15, [0.34, 0.12, 1.3]], [1.6, [0.5, 0.1, 1.15]], [2.5, [1.1, -0.1, -0.1]], [3.4, [1, -0.55, -0.25]], [4.1, [1.1, -0.45, 0]], [4.75, [0.7, -0.22, 0.95]], [5.2, [0.6, -0.15, 1.1]], [5.75, [1.1, 0, 0.15]], [6.1, [1.1, 0.13, 0.1]], [6.7, [0.32, 0.12, 1.3]], [7.3, [0.5, 0.15, 1.35]], [8.6, [0.4, 0.22, 2.1]]] as [number, V3][]).map(([t, from]) => [t * pace, from]),
  });
  const eyes = crossings(t => flight.cameraAt(t).eye, swell, 0, timeline.total);
  const sunk = curve([-1, ...eyes.flatMap(({when}) => [when - 0.02, when + 0.45])], [0, ...eyes.flatMap(({into}) => (into ? [0, 1] : [1, 0]))]);
  return {
    timeline, flight, sunk, cameraAt: t => ({...flight.cameraAt(t), near: 0.08, far: 6000}),
    lightAt: () => ({...hourLight(9.5, -38), bounce: [0.05, 0.13, 0.15]}),
    subjectAt: t => flight.pose(t).at,
    weather: () => ({wind: [2, 0, 1], layer: {bottom: 520, top: 1250, cover: 0.46, puff: 260, patchy: 1, shift: [2300, 1400]}}),
  };
};
const air = {haze: 1 / 9000, veil: 0.5, disc: 1, stars: 0};

export const world: World<Swim> = {
  story: {
    title: '换一口气', description: '三条海豚跳起来又扎进海里，穿过鱼群和珊瑚，冲出水面换一口气。',
    beats: [{id: 'over', seconds: 1.2, label: '跳在半空，扎下去'}, {id: 'under', seconds: 3.7, label: '贴着珊瑚穿过鱼群，抬头看见太阳'}, {id: 'breath', seconds: 1.9, label: '冲出水面'}, {id: 'home', seconds: 1.8, label: '落回海里，游远'}],
    words: {}, narration: [],
    sound: {   // 三条海豚错开入水、出水；镜头跟在后面，晚半秒才进水，水声正好被闷住
      spaces: [{from: ['over', 0], kind: 'field'}, {from: ['over', 0, 1.52], kind: 'under'}, {from: ['breath', 0, 0.57], kind: 'field'}, {from: ['home', 0, 0.28], kind: 'under'}],
      layers: [
        {kind: 'sea', from: ['over', 0, -0.8], to: ['home', 1], gain: 0.7}, {kind: 'breeze', from: ['over', 0, -0.8], to: ['home', 1], gain: 0.15},
        {kind: 'deep', from: ['over', 0, 1.1], to: ['breath', 0, 0.8], gain: 0.8, follow: 0.4}, {kind: 'deep', from: ['home', 0, -0.1], to: ['home', 1, 0.6], gain: 0.8, follow: 0.4},
        {kind: 'gurgle', from: ['over', 0, 0.9], to: ['under', 0.85], gain: [2.2, 0.35]}, {kind: 'gurgle', from: ['breath', 0, 1.7], to: ['home', 1], gain: [2.2, 0.4]},
      ],
      hits: [
        {kind: 'plunge', at: ['over', 0, 0.83], gain: 0.25}, {kind: 'plunge', at: ['over', 0, 1.04], gain: 1.2}, {kind: 'plunge', at: ['over', 0, 1.29], gain: 0.25},
        {kind: 'breach', at: ['breath', 0, -0.08], gain: 0.4}, {kind: 'breach', at: ['breath', 0, 0.12], gain: 0.9}, {kind: 'breach', at: ['breath', 0, 0.64], gain: 1.05}, {kind: 'breath', at: ['breath', 0, 1.0], gain: 0.6}, {kind: 'breath', at: ['breath', 0, 1.3], gain: 0.25},
        {kind: 'plunge', at: ['breath', 0, 1.51], gain: 0.3}, {kind: 'plunge', at: ['breath', 0, 1.71], gain: 1}, {kind: 'plunge', at: ['home', 0, 0.06], gain: 0.3},
        // 尾巴每 0.7 秒摆一个来回（dolphin.ts 里的 t * 9），水跟着软软地涌一下
        ...[3, 4, 5, 6, 11].map(beat => ({kind: 'swish' as const, at: ['over', 0, (beat + 0.25) * Math.PI * 2 / 9] as Moment, gain: 0.6})),
      ],
      sprinkles: [], pads: [],
    },
  },
  air, createPath,
  look: cinema<Swim>({
    grade: (t, path) => { const under = path.sunk(t); return {...studio, exposure: mix(1, 1.6, under), bloomFrom: 1.5, bloom: 0.3, contrast: mix(1.1, 1.14, under), vignette: 0.24, saturation: 1.06, shutter: 0.42, contact: 0.6}; }, air,
    extras: stage => ({
      volume: createUnderwater<Swim>(stage, {swell, clear: 34, above: createBillow<Swim>(stage, (path, t) => path.weather(t))}),
      follow: (path, t) => ({at: path.flight.pose(t).at, radius: 1.5}),
    }),
  }),

  build(stage) {
    const {three} = stage;
    const random = seededRandom(stage.seed);
    const sky = createSky(three, stage.noise, stage.air);
    const parts: Solids[] = [];
    const put: Put = (matter, ...spots) => {
      const part = createSolids(stage, {...matter, count: Math.max(1, spots.length)});
      spots.forEach((spot, i) => part.place(i, ...spot));
      part.commit();
      parts.push(part);
      return part;
    };

    // ------------------------------------------------------------ 海底连着海岛
    const lines = (start: number, low: number, high: number, step: number, grow: number) => {
      const [up, down] = [[start], [] as number[]];
      for (let [at, s] = [start, step]; at < high; s *= grow) up.push((at += s));
      for (let [at, s] = [start, step]; at > low; s *= grow) down.unshift((at -= s));
      return [...down, ...up];
    };
    const [columns, rows] = [lines(0, -520, 130, 0.42, 1.021), lines(-34, -620, 90, 0.5, 1.0135)];
    const [ground, faces]: number[][] = [[], []];
    rows.forEach((z, j) => columns.forEach((x, i) => {
      ground.push(x, seabedAt(x, z), z);
      if (i && j) { const k = j * columns.length + i; faces.push(k, k - columns.length, k - 1, k - 1, k - columns.length, k - columns.length - 1); }
    }));
    const terrain = new three.BufferGeometry();
    terrain.setAttribute('position', new three.Float32BufferAttribute(ground, 3));
    terrain.setIndex(faces);
    terrain.computeVertexNormals();
    const land = put({
      geometry: terrain, color: hex('#cbb68c'), roughness: 0.95,
      surface: /* glsl */ `{
        vec4 g = noiseOn(vWorld*.19, n), f = noiseOn(vWorld*.8, n), w = noiseOn(vWorld*.021, n);
        float rock = smoothstep(.93, .78, n.y + (g.g - .5)*.25);
        if (vWorld.y < 0.) {
          albedo *= .72 + .5*g.g; vec3 crust = mix(vec3(.17, .10, .12), vec3(.30, .24, .10), smoothstep(.35, .65, g.r)); crust = mix(crust, vec3(.10, .19, .12), smoothstep(.55, .75, f.g));
          albedo = mix(albedo*vec3(.40, .385, .35), crust*(.5 + f.b), rock); n = bumped(n, vWorld*.8, mix(.05, .16, rock)); n = bumped(n, vWorld*3.1, .02);
        } else {
          float high = vWorld.y + (g.g - .5)*3.; vec3 leaf = mix(vec3(.018, .05, .012), vec3(.075, .125, .025), f.g)*(.5 + 1.1*w.g);
          albedo = mix(albedo*1.05, leaf, smoothstep(1.6, 3.2, high)); albedo = mix(albedo, vec3(.16, .14, .12)*(.5 + g.g), smoothstep(.62, .45, n.y)*smoothstep(2., 5., high));
          n = bumped(n, vWorld*.19, 1.3*smoothstep(2., 5., high));
        }
      } ${SUNK_GLSL}`,
    }, [[0, 0, 0]]);

    // ------------------------------------------------------------ 珊瑚：鹿角、脑纹、桌面、海扇，沟边上最密
    const spotOn = (near: number, far: number): V3 => { const z = 6 - 88 * random(), x = (random() < 0.5 ? -1 : 1) * mix(near, far, random() ** 1.6) - 2 * Math.sin(z / 17); return [x, seabedAt(x, z), z]; };
    const twig = new three.LatheGeometry([[1, 0], [0.9, 0.4], [0.72, 0.8], [0.5, 0.94], [0.26, 0.99], [0, 1]].map(([x, y]) => new three.Vector2(x, y)), 9);
    /** 从 at 往 way 长出去的一根枝子，再从它身上分出两根，分两回 */
    const branch = (at: V3, way: V3, h: number, w: number, more: number): [V3, V3, V3][] => {
      const l = Math.hypot(...way), d = scale(way, 1 / l);
      return [[at, [w, h, w], [Math.atan2(d[2], d[1]), 0, Math.asin(-d[0])]], ...(more ? [0.5, 0.78] : []).flatMap(u => branch(add(at, scale(d, h * u)), add(d, [1.7 * (random() - 0.5), 0.3, 1.7 * (random() - 0.5)]), h * mix(0.75, 0.45, u), w * 0.78, more - 1))];
    };
    const horns = [...Array(110)].flatMap(() => {
      const [at, tall] = [spotOn(3, 15), 0.45 + 0.55 * random()];
      return Array.from({length: 5}, (_, i) => { const a = i * 1.26 + random(); return branch([at[0], at[1] - 0.08, at[2]], [0.9 * Math.cos(a), 0.55 + 0.7 * random(), 0.9 * Math.sin(a)], tall * (0.7 + 0.4 * random()), 0.03 + 0.045 * tall, 2); }).flat();
    });
    const reef = [
      put({geometry: twig, color: hex('#b8793f'), roughness: 0.9, surface: `albedo = mix(albedo*.55, vec3(.62, .55, .36), smoothstep(.7, 1., vLocal.y)*.8); albedo *= .7 + .6*noiseOn(vWorld*2., n).g; ${SUNK_GLSL}`}, ...horns),
      put({geometry: new three.SphereGeometry(1, 48, 28), color: hex('#8a8a45'), roughness: 0.95, surface: `{ vec4 g = noiseOn(vLocal*vSize*1.1 + vPick.xyz*4., n); float maze = abs(fract(g.g*9.) - .5)*2.; albedo *= .4 + .9*maze; albedo = mix(albedo, albedo.brg*1.1, step(.6, vPick.x)*.6); n = bumped(n, vLocal*vSize*1.1 + vPick.xyz*4., .25); } ${SUNK_GLSL}`},
        ...[...Array(110)].map((): [V3, V3, V3] => { const at = spotOn(3.4, 16), r = 0.3 + 0.75 * random() ** 2; return [[at[0], at[1] + r * 0.15, at[2]], [r, r * 0.78, r], [0, random() * 6, 0]]; })),
      put({geometry: new three.LatheGeometry([[0.02, 0], [0.12, 0.05], [0.1, 0.35], [0.3, 0.52], [1, 0.62], [1.02, 0.66], [0.6, 0.63], [0, 0.6]].map(([x, y]) => new three.Vector2(x, y)), 40), thin: true, color: hex('#5a4a34'), roughness: 0.95, surface: `{ float r = length(vLocal.xz), knob = texture2D(uNoise, vLocal.xz*2.3 + vPick.xy).b; albedo = mix(albedo, vec3(.19, .12, .09), step(.5, vPick.y))*(.55 + .8*knob)*(.7 + .7*smoothstep(.75, 1., r)); n = bumped(n, vWorld*3., .12); } ${SUNK_GLSL}`},
        ...[...Array(46)].map((): [V3, V3, V3] => { const at = spotOn(4.5, 16), r = 0.5 + 0.8 * random(); return [[at[0], at[1] - 0.1, at[2]], [r, r * 0.9, r], [0.2 * (random() - 0.5), random() * 6, 0.2 * (random() - 0.5)]]; })),
      put({geometry: new three.PlaneGeometry(2, 2, 20, 20).translate(0, 0.9, 0), thin: true, color: hex('#a3324e'), roughness: 0.9, through: [0.4, 0.08, 0.14],
        surface: `{ vec2 p = vLocal.xy; float r = length(p), a = atan(p.x, p.y), web = min(abs(fract(a*7. + 1.4*texture2D(uNoise, p*.3).g + r*.6) - .5), abs(fract(r*8. + texture2D(uNoise, p*.4 + .2).g*2.) - .5)*1.25); if (r > .75 + .5*texture2D(uNoise, vec2(a*.17, vPick.x)).g*1.4 || abs(a) > 1.35 || web > .13 + .12*(1. - r)) discard; } ${SUNK_GLSL}`},
        ...[...Array(70)].map((): [V3, V3, V3] => { const at = spotOn(3.2, 12), r = 0.45 + 0.6 * random(); return [[at[0], at[1] - 0.1, at[2]], [r, r, r], [0, random() * 3, 0.3 * (random() - 0.5)]]; })),
    ];

    // ------------------------------------------------------------ 岸上的树：远看是一团团树冠，近水的一排是椰子树
    const canopy: [V3, V3, V3][] = [];
    for (let i = 0; canopy.length < 1300 && i < 30000; i += 1) { const [x, z] = [-90 - 330 * random(), 60 - 420 * random()], y = seabedAt(x, z); if (y > 3.5) { const r = 2.2 + 3.6 * random(); canopy.push([[x, y + r * 0.35, z], [r, r * 0.8, r], [0, random() * 6, 0]]); } }
    const woods = put({geometry: new three.IcosahedronGeometry(1, 2), color: hex('#2f4a1c'), roughness: 0.95, surface: '{ vec4 g = noiseOn(vWorld*.35, n); albedo *= (.35 + 1.1*g.g)*(.6 + .7*vPick.x); n = bumped(n, vWorld*.35, .9); }'}, ...canopy);

    // ------------------------------------------------------------ 鱼群：一团绕着转，海豚冲过来就让开
    const minnow = (() => {
      const rings: [number, number, number][] = [[-0.5, 0.01, 0.02], [-0.36, 0.06, 0.13], [-0.12, 0.09, 0.21], [0.12, 0.07, 0.17], [0.32, 0.03, 0.06], [0.4, 0.018, 0.05], [0.56, 0.006, 0.2]];
      return loft(three, rings.length, 10, (r, a) => { const [z, w, h] = rings[r]!; return [w * Math.cos(a), h * Math.sin(a), z]; });
    })();
    const school = Array.from({length: 420}, () => ({a: random() * 6.28, r: 0.7 + 3.2 * Math.sqrt(random()), y: (random() - 0.5) * 3.2, speed: 0.55 + 0.3 * random(), wave: random() * 9, size: 0.2 + 0.13 * random()}));
    const fish = put({geometry: minnow, color: hex('#d9a21c'), roughness: 0.35, surface: `albedo = mix(albedo, vec3(.75, .78, .72), smoothstep(-.02, -.12, vLocal.y)); albedo = mix(albedo, vec3(.03, .06, .16), stripe(vLocal.z*2.2 + .1, .2)*step(vLocal.z, .3)*.85); ${SUNK_GLSL}`}, ...school.map((): [V3] => [[0, -999, 0]]));

    // ------------------------------------------------------------ 三条海豚：旁边两条走同一条路，一先一后
    const pod = ([[0, [0, 0, 0]], [0.24, [-2.3, -0.1, 0.6]], [-0.2, [-4.3, 0.25, 0.4]]] as [number, V3][]).map(([late, aside]) => ({late, aside, body: createDolphin(stage, SUNK_GLSL)}));
    const sea = createSea(stage, {swell, clouds: true, under: true, deep: [0.004, 0.05, 0.06]});
    const shadow = createShadow(stage, [...pod.flatMap(one => one.body.solids), land, ...reef], {center: [0, 0, 0], reach: 17, size: 2048, soft: 0.03});
    shadow.cover(land, fish, ...reef, ...pod.flatMap(one => one.body.solids));

    let splashes: ReturnType<typeof createSplash>[] | undefined;
    const spray = new three.Group();
    return {
      objects: [shadow.mesh, sky.mesh, sea.mesh, land.mesh, woods.mesh, fish.mesh, spray, ...reef.map(one => one.mesh), ...pod.flatMap(one => one.body.solids.map(part => part.mesh))],
      update(path, t) {
        const {flight, timeline} = path, at = flight.pose(t).at;
        const swims = pod.map(({late}) => (when: number) => flight.pose(when - late));
        const tracks = pod.map(({aside}, i) => (when: number) => add(swims[i]!(when).at, aside));
        if (!splashes) { splashes = tracks.map((track, i) => createSplash({...stage, seed: stage.seed + i}, {swell, track, from: 0, to: timeline.total, size: 0.27})); spray.add(...splashes.flatMap(one => one.objects)); }
        for (const one of splashes) one.update(t);
        pod.forEach(({aside, body}, i) => body.update(swims[i]!, aside, t, i * 2.1));
        const heart: V3 = [-1.2, -6, -26.5];
        school.forEach(({a, r, y, speed, wave, size}, i) => {
          const turn = a + t * speed, home: V3 = [heart[0] + r * Math.cos(turn), heart[1] + y + 0.25 * Math.sin(t * 1.3 + wave), heart[2] + r * Math.sin(turn)];
          const off: V3 = [home[0] - at[0], home[1] - at[1], home[2] - at[2]], far = Math.hypot(...off), push = 2 * Math.exp(-(far * far) / 5);
          const spot = add(home, scale(off, push / (far + 0.3)));
          fish.place(i, spot, [size, size, size], [0, Math.PI - turn + 0.25 * Math.sin(t * 14 + wave) + push * 0.4, 0]);
        });
        fish.commit();
        sea.update({weather: path.weather(t)}, t);
        shadow.refresh([at[0], Math.min(at[1], -3), at[2] - 4]);
      },
      dispose() { for (const part of [...parts, ...pod.map(one => one.body), ...(splashes ?? []), sky, sea, shadow]) part.dispose(); },
    };
  },
};
