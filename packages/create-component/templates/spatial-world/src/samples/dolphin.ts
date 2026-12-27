/**
 * 换一口气：三条海豚跳起来，扎进水里，贴着珊瑚穿过鱼群，抬头看见水面上的太阳，一口气冲出去，再落回海里。
 *
 * 水面上下来回穿，看这一份。镜头一刀没切，三次穿过水面都是跟在海豚后面自己过去的：
 *   机位由 stage/flight.ts 从 ROUTE 算出来；水里的雾、光柱、水花、气泡由 stage/underwater.ts 管，什么时候出水它自己算。
 * 哪里值得照着做：水上那两段按重力抛出去，速度和水下接得上；镜头总比海豚晚半拍过水面，正好从它的水花里钻过去；
 *   水下先往下、再转到它下面仰看，那一圈亮的天就是“要出去了”；曝光在过水面的半秒里慢慢换。
 * 换成别的：鲣鸟扎下来捉鱼、潜水艇浮起来、一只瓶子落进海里，换 createDolphin 和 ROUTE。海底改 seabedAt。
 */
import type * as THREE from 'three';
import {createBillow, type Billow} from '../stage/billow';
import {cinema, studio} from '../stage/cinema';
import {createFlight, type Flight} from '../stage/flight';
import {add, curve, ease, hex, mix, scale, seededRandom, type V3} from '../stage/maths';
import {createSea, createSwell} from '../stage/sea';
import {createSky} from '../stage/sky';
import {createShadow, createSolids, type Solids} from '../stage/solids';
import {hourLight, type Timeline} from '../stage/timeline';
import {createSplash, createUnderwater, crossings, SUNK_GLSL} from '../stage/underwater';
import type {Path, World} from '../stage/types';

type Put = (matter: Parameters<typeof createSolids>[1], ...spots: [at: V3, size?: V3, turn?: V3][]) => Solids;

const swell = createSwell({height: 0.3, from: 140});
const LONG = 2.5;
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
    seats: ([[0, [1.15, 0.12, 0.75]], [0.65, [0.85, 0.15, 1]], [1.2, [0.35, 0.12, 1.35]], [1.8, [0.5, 0.1, 1.25]], [2.6, [0.75, -0.25, 1]], [3.4, [0.65, -0.8, 0.7]], [4.1, [0.9, -0.55, 0.65]], [4.8, [0.85, -0.25, 0.85]], [5.2, [0.6, -0.15, 1.15]], [5.8, [0.9, -0.05, 1]], [6.15, [0.9, 0.15, 1]], [6.75, [0.32, 0.12, 1.35]], [7.3, [0.5, 0.15, 1.35]], [8.6, [0.2, 0.15, 2.7]]] as [number, V3][]).map(([t, from]) => [t * pace, from]),
  });
  const eyes = crossings(t => flight.cameraAt(t).eye, swell, 0, timeline.total);
  const sunk = curve([-1, ...eyes.flatMap(({when}) => [when - 0.02, when + 0.45])], [0, ...eyes.flatMap(({into}) => (into ? [0, 1] : [1, 0]))]);
  return {
    timeline, flight, sunk, cameraAt: t => ({...flight.cameraAt(t), near: 0.08, far: 6000}),
    lightAt: () => hourLight(9.5, -38),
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
    sound: {
      spaces: [{from: ['over', 0], kind: 'field'}, {from: ['under', 0], kind: 'cabin'}, {from: ['breath', 0.1], kind: 'field'}, {from: ['home', 0.05], kind: 'cabin'}],
      layers: [{kind: 'waves', from: ['over', 0], to: ['over', 1], gain: 0.8}, {kind: 'hum', from: ['under', 0], to: ['under', 1], gain: 0.5}, {kind: 'waves', from: ['breath', 0.05], to: ['breath', 1], gain: 0.8}, {kind: 'hum', from: ['home', 0], to: ['home', 1], gain: 0.5}],
      hits: [{kind: 'splash', at: ['over', 0.88], gain: 0.9}, {kind: 'whoosh', at: ['under', 0.86], gain: 0.5}, {kind: 'splash', at: ['breath', 0.05], gain: 1}, {kind: 'splash', at: ['breath', 0.93], gain: 0.9}],
      sprinkles: [{kind: 'bubbles', from: ['under', 0], to: ['under', 0.5], perSecond: 9, gain: 0.4}, {kind: 'bubbles', from: ['home', 0.05], to: ['home', 0.8], perSecond: 8, gain: 0.4}],
      pads: [{from: ['under', 0.05], to: ['breath', 0], notes: [98, 146.8, 220], gain: 0.6}, {from: ['breath', 0], to: ['home', 0.2], notes: [146.8, 220, 293.7, 440], gain: 0.9}, {from: ['home', 0.2], to: ['home', 1], notes: [98, 146.8, 246.9], gain: 0.5}],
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
    const pod = ([[0, [0, 0, 0]], [0.24, [-2.3, -0.1, 0.6]], [-0.2, [-4.3, 0.25, 0.4]]] as [number, V3][]).map(([late, aside]) => ({late, aside, body: createDolphin(three, put)}));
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
      dispose() { for (const part of [...parts, ...(splashes ?? []), sky, sea, shadow]) part.dispose(); },
    };
  },
};

/** 一圈一圈的截面连成一个壳。at 给第 r 圈、转到 a 的那一点 */
function loft(three: typeof THREE, rings: number, spokes: number, at: (r: number, a: number) => V3) {
  const [position, index]: number[][] = [[], []];
  for (let r = 0; r < rings; r += 1) for (let s = 0; s < spokes; s += 1) {
    position.push(...at(r, (s / spokes) * Math.PI * 2));
    if (r) { const [a, b] = [r * spokes + s, r * spokes + ((s + 1) % spokes)]; index.push(a, b, a - spokes, b, b - spokes, a - spokes); }
  }
  const geometry = new three.BufferGeometry();
  geometry.setAttribute('position', new three.Float32BufferAttribute(position, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

/** 海豚：身子每一节都落在它刚才游过的路上，所以跳起来、扎下去时自己会弯；尾巴再上下打水 */
function createDolphin(three: typeof THREE, put: Put) {
  const [RINGS, SPOKES] = [72, 36];
  // 从嘴尖到尾巴：[在哪, 半宽, 半高, 中心往上多少]，单位是身长
  const rows: [number, number, number, number][] = [[0, 0.004, 0.004, -0.016], [0.012, 0.014, 0.011, -0.016], [0.045, 0.021, 0.017, -0.017], [0.08, 0.026, 0.021, -0.013], [0.102, 0.042, 0.046, 0.001], [0.15, 0.063, 0.069, 0.004], [0.23, 0.081, 0.088, 0], [0.34, 0.088, 0.099, 0], [0.47, 0.08, 0.094, 0.002], [0.62, 0.056, 0.073, 0.006], [0.76, 0.031, 0.049, 0.008], [0.88, 0.019, 0.031, 0.006], [0.96, 0.014, 0.016, 0.002], [1, 0.006, 0.006, 0]];
  const [wide, tall, lift] = [1, 2, 3].map(k => curve(rows.map(row => row[0]), rows.map(row => row[k]!))) as [(u: number) => number, (u: number) => number, (u: number) => number];
  const body = loft(three, RINGS, SPOKES, (r, a) => [Math.cos(a), Math.sin(a), r]);
  const skin = new Float32Array(RINGS * SPOKES * 3);
  const spotOf = (r: number) => (r / (RINGS - 1)) ** 1.15;                     // 头那边密一些
  for (let r = 0; r < RINGS; r += 1) for (let s = 0; s < SPOKES; s += 1) { const a = (s / SPOKES) * Math.PI * 2; skin.set([spotOf(r), Math.sin(a), Math.cos(a)], (r * SPOKES + s) * 3); }
  body.setAttribute('aSkin', new three.BufferAttribute(skin, 3));
  const hide = `{
    float g = texture2D(uNoise, vSkin.xy*vec2(2.1, .4)).g - .5, up = vSkin.y + .35*g - .5*smoothstep(.2, .5, vSkin.x)*(1. - smoothstep(.55, .8, vSkin.x)) + .3*smoothstep(.14, 0., vSkin.x);
    albedo = mix(vec3(.50, .50, .49), vec3(.155, .185, .21), smoothstep(-.62, -.3, up)); albedo = mix(albedo, vec3(.042, .055, .07), smoothstep(-.02, .42, up));
    vec2 eye = vec2((vSkin.x - .128)*2.5, (vSkin.y + .16)*.13); float d = length(eye);
    albedo = mix(albedo, vec3(.03, .04, .05), smoothstep(.034, .016, d)*.8); if (d < .0125) { albedo = vec3(.004); rough = .06; }
    float mouth = abs(vSkin.y + .28 - 1.1*max(vSkin.x - .075, 0.)*4.); albedo *= 1. - .7*smoothstep(.09, .03, mouth)*step(vSkin.x, .112)*step(.006, vSkin.x);
  }`;
  const torso = put({geometry: body, color: [0.1, 0.12, 0.14], roughness: 0.2, surface: `${hide} ${SUNK_GLSL}`}, [[0, 0, 0]]);
  /** 一片鳍：往 x 方向伸出去，rows 是 [伸出多远, 前缘 z, 前后多宽, 厚] */
  const fin = (one: [number, number, number, number][], both: boolean) => {
    const shape = [0, 1, 2, 3].map(k => curve(one.map((_, i) => i), one.map(row => row[k]!)));
    const half = Array.from({length: 24}, (_, i) => shape.map(f => f((i / 23) * (one.length - 1))) as [number, number, number, number]);
    const all = both ? [...half.slice(1).reverse().map(([x, ...rest]) => [-x, ...rest] as [number, number, number, number]), ...half] : half;
    return loft(three, all.length, 24, (r, a) => { const [x, lead, chord, thick] = all[r]!, u = (1 - Math.cos(a)) / 2; return [x, (a < Math.PI ? 1 : -1) * 2.6 * Math.sqrt(u) * (1 - u) * thick * 0.5, lead + chord * u]; });
  };
  const dark = {color: [0.045, 0.058, 0.072] as V3, roughness: 0.22, surface: SUNK_GLSL};
  const flukes = put({geometry: fin([[0, -0.12, 0.17, 0.045], [0.08, -0.08, 0.2, 0.034], [0.2, 0.01, 0.17, 0.02], [0.3, 0.11, 0.1, 0.01], [0.35, 0.19, 0.02, 0.003]], true), ...dark}, [[0, 0, 0]]);
  const dorsal = put({geometry: fin([[0, -0.2, 0.42, 0.05], [0.1, -0.1, 0.31, 0.035], [0.2, 0.05, 0.18, 0.02], [0.26, 0.17, 0.08, 0.01], [0.275, 0.24, 0.01, 0.003]], false).rotateZ(Math.PI / 2), ...dark}, [[0, 0, 0]]);
  const arm = fin([[0, -0.09, 0.2, 0.045], [0.14, -0.03, 0.19, 0.03], [0.27, 0.09, 0.12, 0.016], [0.36, 0.2, 0.05, 0.006], [0.38, 0.24, 0.01, 0.002]], false);
  const arms = put({geometry: arm, ...dark}, [[0, 0, 0]], [[0, 0, 0]]);
  const positions = body.getAttribute('position') as THREE.BufferAttribute;
  const turned = (front: V3, up: V3, right: V3): V3 => [Math.atan2(front[1], -front[2]), Math.asin(Math.max(-1, Math.min(1, -front[0]))), Math.atan2(-up[0], right[0])];
  return {
    solids: [torso, flukes, dorsal, arms],
    update(swim: (t: number) => ReturnType<Flight['pose']>, aside: V3, t: number, phase: number) {
      const now = swim(t), wet = ease(0.6, -0.6, now.at[1]);
      /** 身上第 u 处的脊梁在哪。0 是嘴尖 */
      const spine = (u: number) => {
        const pose = swim(t + ((0.4 - u) * LONG) / now.speed), beat = LONG * (0.012 + 0.075 * u * u) * mix(0.3, 1, wet) * Math.sin(t * 11 + phase - u * 3.4);
        return {...pose, at: add(add(pose.at, aside), scale(pose.up, beat))};
      };
      for (let r = 0; r < RINGS; r += 1) {
        const u = spotOf(r), {at, up, right} = spine(u);
        for (let s = 0; s < SPOKES; s += 1) {
          const a = (s / SPOKES) * Math.PI * 2, x = Math.cos(a) * wide(u) * LONG, y = (Math.sin(a) * tall(u) + lift(u)) * LONG;
          positions.setXYZ(r * SPOKES + s, at[0] + right[0] * x + up[0] * y, at[1] + right[1] * x + up[1] * y, at[2] + right[2] * x + up[2] * y);
        }
      }
      positions.needsUpdate = true;
      body.computeVertexNormals();
      /** 装在身上第 u 处，顺着那里的朝向 */
      const mount = (u: number, high: number) => {
        const [here, a, b] = [spine(u), spine(u - 0.03), spine(u + 0.03)];
        const way: V3 = [a.at[0] - b.at[0], a.at[1] - b.at[1], a.at[2] - b.at[2]], front = scale(way, 1 / Math.hypot(...way)), right = here.right;
        const up: V3 = [right[1] * front[2] - right[2] * front[1], right[2] * front[0] - right[0] * front[2], right[0] * front[1] - right[1] * front[0]];
        return {at: add(here.at, scale(up, high * LONG)), front, up, right};
      };
      const tail = mount(0.985, 0), back = mount(0.47, 0.085), chest = mount(0.25, -0.045);
      flukes.place(0, tail.at, [1, 1, 1], turned(tail.front, tail.up, tail.right));
      dorsal.place(0, back.at, [1, 1, 1], turned(back.front, back.up, back.right));
      // 胸鳍往外往下斜着张开，左边那片是右边的镜像
      [1, -1].forEach((side, i) => {
        const droop = 0.75, across = add(scale(chest.right, Math.cos(droop) * side), scale(chest.up, -Math.sin(droop)));
        const over: V3 = [across[1] * chest.front[2] - across[2] * chest.front[1], across[2] * chest.front[0] - across[0] * chest.front[2], across[0] * chest.front[1] - across[1] * chest.front[0]];
        arms.place(i, add(chest.at, scale(chest.right, side * 0.06 * LONG)), [1, 1, 1], turned(chest.front, over, across));
      });
      for (const one of [flukes, dorsal, arms]) one.commit();
    },
  };
}
