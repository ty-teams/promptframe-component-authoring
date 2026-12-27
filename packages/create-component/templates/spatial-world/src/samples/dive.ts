/**
 * 扎进峡湾：一架红色的水上飞机在云上平飞，翻过身来头朝下钻进云缝，贴着一圈瀑布掉进峡湾，浮筒擦着水从帆船旁边掠过去，再拉起来。
 *
 * 跟着一个东西翻身俯冲，看这一份：飞机怎么翻、镜头挂在哪，都由 stage/flight.ts 从 ROUTE 这一条路线算出来，这里没有写过一个角度。
 * 快是怎么看出来的：扎下去时四面是瀑布和崖壁，掠水时浮筒擦出两道水花、帆船从旁边一条条过去，路上撒着水珠。把这些拿掉，同样的速度就像停着。
 * 换成别的：鸟、纸飞机、无人机换 createPlane；山谷换成楼群、树林、珊瑚礁，改 landAt，路线跟着地形重新摆，
 *   摆完把 landAt 和 flight.pose(t).at 逐帧比一遍，看有没有撞上。
 */
import {createBillow, type Billow} from '../stage/billow';
import {cinema, studio} from '../stage/cinema';
import {createFlight, type Flight} from '../stage/flight';
import {clamp01, curve, ease, hex, mix, scale, add, seededRandom, type V3} from '../stage/maths';
import {createSea, createSwell} from '../stage/sea';
import {createSky} from '../stage/sky';
import {createShadow, createSolids, type Solids} from '../stage/solids';
import {hourLight, type Timeline} from '../stage/timeline';
import type {Path, Stage, World} from '../stage/types';

// ------------------------------------------------------------ 地形：一条峡湾，尽头是半圆的崖壁。一个单位一米，水面在 0
const lattice = (() => { const random = seededRandom(77); return Array.from({length: 4096}, random); })();
const value = (x: number, y: number) => {
  const [i, j] = [Math.floor(x), Math.floor(y)], [u, v] = [ease(0, 1, x - i), ease(0, 1, y - j)];
  const at = (a: number, b: number) => lattice[(a & 63) * 64 + (b & 63)]!;
  return mix(mix(at(i, j), at(i + 1, j), u), mix(at(i, j + 1), at(i + 1, j + 1), u), v);
};
/** 山脊：一层比一层细，0 到 1 */
const ridges = (x: number, y: number, layers = 6) => {
  let [sum, much] = [0, 0.5];
  for (let k = 0; k < layers; k += 1) { sum += much * (1 - Math.abs(value(x * 2 ** k + k * 7.3, y * 2 ** k + k * 3.1) * 2 - 1)); much *= 0.5; }
  return sum;
};
const HEAD = -210;
const middle = (z: number) => 34 * Math.sin((z - HEAD) / 170) * ease(HEAD, HEAD - 160, z);
/** 离水边多远，负数在水里 */
const shoreAt = (x: number, z: number) => (z > HEAD ? Math.hypot(x - middle(HEAD), z - HEAD) : Math.abs(x - middle(z))) - 110 - 46 * ease(-420, -760, z);
const landAt = (x: number, z: number) => {
  const wild = ridges(x / 95 + 3, z / 95 + 8), e = shoreAt(x, z) - 26 + 44 * wild;
  if (e < 0) return Math.max(-16, e * 0.9);
  const steps = 14 * Math.sin(e * 0.11 + 5 * wild);                                              // 崖上一级一级的台
  const cliff = 236 * (1 - Math.exp(-((e / 40) ** 1.25))) * (0.72 + 0.42 * wild) + steps * ease(0, 30, e) * (1 - ease(60, 110, e));
  const side = ease(120, 330, Math.abs(x) + 0.55 * Math.max(0, z)) * ease(40, 170, e);            // 两边才有高峰，正中间留给飞机过
  return cliff + side * 330 * ridges(x / 330 + 1.7, z / 330 + 5.2, 7) ** 1.7;
};

/** 瀑布：朝哪边（0 是正后方，90 是右边）、从多高掉下来、落在水边哪一点 */
const FALLS = ([[6, 226, 1], [-62, 205, 0.6], [58, 190, 0.7], [104, 170, 0.45], [-112, 180, 0.5]] as const).map(([degrees, top, wide]) => {
  const a = (degrees * Math.PI) / 180, way: V3 = [Math.sin(a), 0, Math.cos(a)];
  /** 顺着这个方向走多远，地面就有 y 那么高 */
  const wall = (y: number, x = 0) => { let r = 60; while (r < 340 && landAt(middle(HEAD) + way[0] * r + way[2] * x, HEAD + way[2] * r - way[0] * x) < y) r += 0.6; return r; };
  const foot = wall(-1);
  return [{way, top, wide, wall}, a, [middle(HEAD) + way[0] * (foot - 5), -2, HEAD + way[2] * (foot - 5)] as V3] as const;
});

// ------------------------------------------------------------ 路线：平飞、扎下去、改平、掠水、拉起来
const ROUTE: [number, V3][] = [
  [0, [-70, 341, 172]], [1, [-41, 347, 98]], [2, [-11, 353, 24]], [2.5, [-2, 353, -16]], [3, [2, 333, -58]], [3.5, [4, 290, -98]], [4, [5, 231, -128]], [4.5, [5, 163, -150]], [5, [4, 92, -176]],
  [5.5, [3, 33, -224]], [6, [1.5, 7.4, -290]], [6.4, [0.8, 2.75, -342]], [6.9, [0, 2.4, -406]], [7.4, [0, 2.6, -466]], [7.9, [2.5, 6.2, -524]], [8.5, [12, 16, -592]], [9.2, [34, 37, -668]],
];
const SIZE = 9;
type Dive = Path & {flight: Flight; landAt: typeof landAt; weather(t: number): Billow};
const createPath = (timeline: Timeline): Dive => {
  const pace = timeline.total / 9.2;
  const flight = createFlight({
    size: SIZE, route: ROUTE.map(([t, at]) => [t * pace, at]), ground: (x, z) => Math.max(0, landAt(x, z)),
    seats: ([[0, [0.5, 0.42, 2.1]], [1.9, [-0.2, 0.5, 1.75]], [3.4, [0, 0.46, 1.6]], [5.1, [0.25, 0.5, 1.7]], [6.2, [0.75, 0.3, 1.35]], [7.1, [1.3, 0.2, 0.35]], [8, [0.8, 0.3, 1.5]], [9.2, [0.2, 0.5, 2.6]]] as [number, V3][]).map(([t, from]) => [t * pace, from]),
  });
  return {
    timeline, flight, landAt, cameraAt: t => ({...flight.cameraAt(t), near: 0.6, far: 9000}),
    lightAt: () => ({...hourLight(15.2, 82), sunColor: [2.6, 2.46, 2.28], zenith: [0.115, 0.225, 0.45], horizon: [0.56, 0.66, 0.77]}),   // 雪山的下午：天光比平地亮，云才是白的
    subjectAt: t => flight.pose(t).at,
    weather: () => ({
      wind: [3, 0, 1.5], layer: {bottom: 258, top: 318, cover: 0.56, puff: 22, shift: [60, 20]},
      plumes: FALLS.map(([, , foot], i) => ({from: foot, since: -60, width: i ? 9 : 15, rise: i ? 8 : 12, spread: 0.7, tint: [0.86, 0.9, 0.94], fade: 5})),
    }),
  };
};

export const world: World<Dive> = {
  story: {
    title: '扎进峡湾', description: '红色水上飞机在云上翻身，贴着瀑布扎进峡湾，擦着水面飞出去。',
    beats: [{id: 'cruise', seconds: 2.5, label: '云上平飞，慢慢翻过身来'}, {id: 'dive', seconds: 3.1, label: '钻进云缝，贴着瀑布扎下去'}, {id: 'skim', seconds: 3.6, label: '改平，浮筒擦着水掠过帆船'}],
    words: {}, narration: [],
    sound: {
      spaces: [{from: ['cruise', 0], kind: 'field'}],
      layers: [{kind: 'hum', from: ['cruise', 0], to: ['skim', 1], gain: 0.7, follow: 0.5}, {kind: 'wind', from: ['cruise', 0], to: ['skim', 1], gain: 1, follow: 0.9}, {kind: 'stream', from: ['dive', 0.35], to: ['skim', 0.25], gain: 0.7}, {kind: 'waves', from: ['skim', 0], to: ['skim', 1], gain: 0.4}],
      hits: [{kind: 'whoosh', at: ['dive', 0.05], gain: 0.8}, {kind: 'whoosh', at: ['dive', 0.95], gain: 1}, {kind: 'drum', at: ['skim', 0.06], gain: 0.7}, {kind: 'whoosh', at: ['skim', 0.33], gain: 0.7}, {kind: 'whoosh', at: ['skim', 0.55], gain: 0.7}],
      sprinkles: [], pads: [{from: ['cruise', 0], to: ['dive', 0.2], notes: [110, 164.8, 220], gain: 0.5}, {from: ['skim', 0.05], to: ['skim', 1], notes: [146.8, 220, 293.7, 440], gain: 0.8}],
    },
  },
  air: {haze: 1 / 3200, veil: 0.8, disc: 1, stars: 0}, createPath,
  look: cinema<Dive>({
    grade: {...studio, bloomFrom: 1.5, bloom: 0.28, contrast: 1.12, vignette: 0.26, saturation: 1.08, shutter: 0.42, contact: 0.5}, air: {haze: 1 / 3200, veil: 0.8, disc: 1, stars: 0},
    extras: stage => ({
      volume: createBillow<Dive>(stage, (path, t) => path.weather(t)),
      follow: (path, t) => ({at: path.flight.pose(t).at, radius: 6.2}),
    }),
  }),

  build(stage) {
    const {three} = stage;
    const random = seededRandom(stage.seed);
    const sky = createSky(three, stage.noise, stage.air);
    const parts: Solids[] = [];
    const put = (matter: Parameters<typeof createSolids>[1], ...spots: [at: V3, size?: V3, turn?: V3][]) => {
      const part = createSolids(stage, {...matter, count: Math.max(1, spots.length)});
      spots.forEach((spot, i) => part.place(i, ...spot));
      part.commit();
      parts.push(part);
      return part;
    };

    // ------------------------------------------------------------ 山：崖壁那里格子密，越远越疏
    const lines = (start: number, low: number, high: number, step: number, grow: number) => {
      const [up, down] = [[start], [] as number[]];
      for (let [at, s] = [start, step]; at < high; s *= grow) up.push((at += s));
      for (let [at, s] = [start, step]; at > low; s *= grow) down.unshift((at -= s));
      return [...down, ...up];
    };
    const columns = [...lines(-126, -1500, -10, 2, 1.022), ...lines(126, 0, 1500, 2, 1.022)].filter((x, i, all) => !i || x > all[i - 1]! + 0.5);
    const rowsZ = lines(-112, -2100, 420, 1.7, 1.0135);
    const [ground, faces]: number[][] = [[], []];
    rowsZ.forEach((z, j) => columns.forEach((x, i) => {
      ground.push(x, landAt(x, z), z);
      if (i && j) { const k = j * columns.length + i; faces.push(k, k - columns.length, k - 1, k - 1, k - columns.length, k - columns.length - 1); }
    }));
    const terrain = new three.BufferGeometry();
    terrain.setAttribute('position', new three.Float32BufferAttribute(ground, 3));
    terrain.setIndex(faces);
    terrain.computeVertexNormals();
    const land = put({
      geometry: terrain, color: hex('#57565a'), roughness: 0.92,
      surface: /* glsl */ `{
        vec4 wide = noiseOn(vWorld*.011, n), mid = noiseOn(vWorld*.045, n), fine = noiseOn(vWorld*.21, n);
        float streak = texture2D(uNoise, vec2((abs(n.x) > abs(n.z) ? vWorld.z : vWorld.x)*.019 + wide.g*.2, vWorld.y*.0032)).r;       // 崖上往下淌的水迹
        float flat_ = n.y + (mid.g - .5)*.35 + (fine.r - .5)*.18, high = vWorld.y + (wide.r - .5)*90.;
        albedo *= (.5 + .8*mid.g + .35*(fine.b - .5))*(.5 + .95*smoothstep(.25, .7, streak)); albedo = mix(albedo, albedo*vec3(1.2, 1.05, .9), smoothstep(.5, .75, wide.g));
        albedo *= 1. - .35*stripe(vWorld.y*.085 + mid.r*1.6 + wide.r*2., .35)*(1. - smoothstep(.45, .7, n.y));              // 崖上一层一层的石头
        albedo *= mix(.45, 1., smoothstep(.5, 5., vWorld.y));                                                               // 水边是湿的
        vec3 grass = mix(vec3(.03, .07, .018), vec3(.1, .145, .035), fine.g)*(.55 + .9*wide.g);
        float green = smoothstep(.3, .5, flat_ + .7*(streak - .5) + .3*(wide.b - .5) + .15*(mid.b - .5))*(1. - smoothstep(170., 235., high))*smoothstep(3., 9., vWorld.y);
        albedo = mix(albedo, grass, green); rough = mix(rough, .97, green);
        float snow = smoothstep(.5, .66, flat_ + .12*smoothstep(240., 420., high))*smoothstep(190., 250., high);
        albedo = mix(albedo, vec3(.8, .85, .93), snow); rough = mix(rough, .75, snow);
        n = bumped(bumped(n, vWorld*vec3(.045, .02, .045), mix(2.6, .5, snow)), vWorld*.21, mix(.3, .08, snow));
      }`,
    }, [[0, 0, 0]]);

    // 瀑布：贴着崖壁挂下来，越往下越宽
    const [strips, order]: number[][] = [[], []];
    const flow: number[] = [];
    for (const [{way, top, wide, wall}] of FALLS) {
      const [first, ROWS, COLS] = [strips.length / 3, 110, 18];
      const drape = Array.from({length: ROWS + 1}, (_, j) => wall(mix(top, -3, j / ROWS)));
      for (let j = ROWS - 1; j >= 0; j -= 1) drape[j] = Math.min(drape[j]!, drape[j + 1]! + 7);     // 遇到凸出来的石头就先离开崖壁，不折回去
      for (let j = 0; j <= ROWS; j += 1) for (let i = 0; i <= COLS; i += 1) {
        const [u, y] = [(i / COLS) * 2 - 1, mix(top, -3, j / ROWS)], half = mix(3.6, 11, (j / ROWS) ** 0.7) * wide;
        const r = Math.min(drape[j]!, wall(y, u * half)) - 1.6 - 2.4 * (1 - u * u) * wide;
        strips.push(middle(HEAD) + way[0] * r + way[2] * u * half, y, HEAD + way[2] * r - way[0] * u * half);
        flow.push(u, half, top);
        if (i && j) { const k = first + j * (COLS + 1) + i; order.push(k, k - COLS - 1, k - 1, k - 1, k - COLS - 1, k - COLS - 2); }
      }
    }
    const ribbon = new three.BufferGeometry();
    ribbon.setAttribute('position', new three.Float32BufferAttribute(strips, 3));
    ribbon.setAttribute('aFlow', new three.Float32BufferAttribute(flow, 3));
    ribbon.setIndex(order);
    ribbon.computeVertexNormals();
    const falls = put({
      geometry: ribbon, thin: true, color: hex('#e6eff3'), roughness: 0.6,
      surface: /* glsl */ `{
        float across = vFlow.x*vFlow.y, drop = sqrt(max(vFlow.z - vLocal.y, 0.))*3.2 - uTime*7., own = vFlow.z*.37;
        float strand = texture2D(uNoise, vec2(across*.055 + own, drop*.045)).g*.6 + texture2D(uNoise, vec2(across*.16 + own, drop*.09)).b*.5;
        if (strand < .34 + .5*abs(vFlow.x*vFlow.x*vFlow.x)) discard;
        albedo *= .6 + .75*smoothstep(.4, .75, strand); glow = albedo*(uZenith*.7 + uHorizon*.16);
      }`,
    }, [[0, 0, 0]]);

    // 松树：坡缓的地方才长
    const tier: [number, number][] = [[0, 0], [0.035, 0], [0.035, 0.12], [0.24, 0.1], [0.12, 0.34], [0.19, 0.32], [0.085, 0.58], [0.13, 0.56], [0, 1]];
    const spots: [V3, V3, V3][] = [];
    for (let i = 0; spots.length < 3200 && i < 90000; i += 1) {
      const [x, z] = [(random() - 0.5) * 560, 60 - 860 * random()], y = landAt(x, z);
      if (y < 3 || y > 190 || value(x / 40, z / 40) < 0.38) continue;
      if (Math.hypot(landAt(x + 2, z) - y, landAt(x, z + 2) - y) > 3.4) continue;
      const tall = 7 + 8 * random();
      spots.push([[x, y - 0.6, z], [tall * 0.85, tall, tall * 0.85], [0, i, 0]]);
    }
    const pines = put({geometry: new three.LatheGeometry(tier.map(p => new three.Vector2(...p)), 9), color: hex('#22391f'), roughness: 0.95, surface: 'albedo *= (.45 + .9*vPick.x)*(.55 + .6*vLocal.y);'}, ...spots);

    // 帆船：飞机从它们中间过去
    const swell = createSwell({height: 0.35, from: 200});
    const sea = createSea(stage, {swell, boats: 2, clouds: true, deep: [0.003, 0.03, 0.042]});
    const shape = (w: number) => new three.Shape().moveTo(0, 0).lineTo(w, 0.2).quadraticCurveTo(w * 0.42, 4.6, 0, 9.4).lineTo(0, 0);
    const sail = (w: number) => new three.ShapeGeometry(shape(w), 24).rotateY(-Math.PI / 2);
    const yachts = ([[-34, -398, 0.5], [-58, -436, 1.1], [-30, -474, 0.2], [-72, -512, -0.6], [22, -560, 0.9], [-38, -590, 1.4], [58, -640, 0.3]] as const).map(([x, z, turn]) => {
      const group = new three.Group();
      group.position.set(x, 0, z);
      group.rotation.y = turn;
      const own = [
        put({geometry: new three.SphereGeometry(1, 40, 14, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).scale(1.5, 1.3, 5), thin: true, color: hex('#e8e6df'), roughness: 0.3, surface: 'albedo = mix(albedo, vec3(.03, .07, .16), step(vLocal.y, -.75));'}, [[0, 1.05, 0]]),
        put({geometry: new three.CylinderGeometry(1, 1, 0.12, 40).scale(1.44, 1, 4.85), color: hex('#9a6a3e'), roughness: 0.6}, [[0, 1, 0]]),
        put({geometry: new three.CylinderGeometry(0.06, 0.08, 11, 10), color: hex('#d8d2c4'), roughness: 0.5}, [[0, 6.4, -0.8]]),
        put({geometry: sail(4.4), thin: true, color: hex('#f2ede0'), through: [0.5, 0.46, 0.38], roughness: 0.9, surface: 'albedo *= 1. - .18*stripe(vLocal.y*.7, .06);'}, [[0, 2, -0.7]]),
        put({geometry: sail(-3.1), thin: true, color: hex('#d9552c'), through: [0.45, 0.13, 0.05], roughness: 0.9}, [[0, 1.7, -1.1], [1, 0.8, 1]]),
      ];
      for (const one of own) group.add(one.mesh);
      return {group, own};
    });

    // 海鸥：在崖壁前头盘旋，飞机从中间冲过去。翅膀细长、往后折，翅尖是黑的
    const wing = new three.BufferGeometry();
    const half = (s: number) => [0, 0.02, -0.16, 0, 0.02, 0.14, s * 0.6, 0.2, -0.24, s * 0.62, 0.2, 0.02, s * 1.35, 0.06, 0.16];
    wing.setAttribute('position', new three.Float32BufferAttribute([...half(1), ...half(-1), 0, 0, -0.5, 0.075, 0, -0.1, -0.075, 0, -0.1, 0, 0.09, -0.15, 0.11, 0.01, 0.52, -0.11, 0.01, 0.52, 0, -0.07, -0.1], 3));
    wing.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4, 5, 7, 6, 6, 7, 8, 7, 9, 8, 10, 13, 11, 10, 12, 13, 11, 13, 14, 12, 15, 13, 13, 15, 14, 10, 11, 16, 10, 16, 12, 11, 14, 16, 12, 16, 15]);
    wing.computeVertexNormals();
    const flock = Array.from({length: 34}, () => [random() * 6.283, 14 + 26 * random(), 90 + 130 * random(), 0.5 + 0.35 * random(), random() * 9] as const);
    const gulls = put({geometry: wing, thin: true, color: hex('#eceae4'), roughness: 0.9, surface: 'albedo *= 1. - .8*smoothstep(1., 1.15, abs(vLocal.x));'}, ...flock.map((): [V3] => [[0, 0, 0]]));
    const mist = put({geometry: new three.IcosahedronGeometry(1, 1), color: [0.9, 0.95, 1], roughness: 1, surface: 'glow = vec3(.3, .33, .36);'}, ...[...Array(420)].map((): [V3] => [[0, -99, 0]]));

    // 浮筒擦起来的水：每一颗什么时候溅起来、往哪边飞都是定好的，落回水面就沉到底下去
    const SPRAY = 5200;
    const spray = put({geometry: new three.IcosahedronGeometry(1, 1), color: [0.36, 0.4, 0.43], roughness: 0.7, surface: 'glow = uHorizon*.12;'}, ...[...Array(SPRAY)].map((): [V3] => [[0, -99, 0]]));
    const throws = Array.from({length: SPRAY}, (_, i) => ({side: i % 2 ? 1 : -1, wait: (i + random()) / SPRAY, off: (random() - 0.5) * 0.5, out: -1.5 + 8.5 * random() ** 1.5, up: 1.2 + 7.6 * random() ** 1.7, drag: 0.05 + 0.55 * random(), size: 0.006 + 0.02 * random() ** 3}));

    const plane = createPlane(stage, put);
    const shadow = createShadow(stage, [land, pines, falls, ...yachts.flatMap(one => one.own)], {center: [0, 110, -330], reach: 460, size: 3072, soft: 0.012});
    shadow.cover(land, pines, falls, sea, ...yachts.flatMap(one => one.own));
    const own = createShadow(stage, plane.solids, {center: [0, 0, 0], reach: 7.5, size: 1536, soft: 0.02});
    own.cover(...plane.solids);
    let scattered = false;

    return {
      objects: [shadow.mesh, own.mesh, sky.mesh, sea.mesh, land.mesh, falls.mesh, pines.mesh, gulls.mesh, mist.mesh, spray.mesh, plane.group, ...yachts.map(one => one.group)],
      update(path, t) {
        const {at, turn} = path.flight.pose(t);
        if (!scattered) { scattered = true; path.flight.beside(420, 7, 34).forEach((spot, i) => { const s = 0.03 + 0.05 * ((i * 0.37) % 1); mist.place(i, spot[1] > 250 ? [0, -99, 0] : spot, [s, s, s]); }); mist.commit(); }
        plane.group.position.set(...at);
        plane.group.rotation.set(...turn);
        plane.update(t);
        flock.forEach(([a, r, y, speed, phase], i) => {
          const w = a + t * speed;
          gulls.place(i, [22 + Math.cos(w) * r, y + 3 * Math.sin(t * 0.6 + phase), -168 + Math.sin(w) * r * 0.8], [1, 0.4 + 1.7 * Math.sin(t * 9 + phase), 1], [0, -w - Math.PI, 0.35]);
        });
        gulls.commit();
        yachts.forEach(({group}, i) => { group.position.y = swell.heightAt(group.position.x, group.position.z, t, 6); group.rotation.z = 0.12 + 0.03 * Math.sin(t * 0.9 + i * 2); });
        const pace = path.timeline.total / 9.2, [touch, leave] = [6.32 * pace, 7.5 * pace];
        throws.forEach(({side, wait, off, out, up, drag, size}, i) => {
          const born = mix(touch, leave, wait), age = t - born, high = up * age - 4.9 * age * age;
          if (age < 0 || high < -0.3) { spray.place(i, [0, -99, 0]); return; }
          const from = path.flight.pose(born), run = from.speed * drag * age, reach = side * (1.35 + off + out * age);
          spray.place(i, [from.at[0] + from.front[0] * run + from.right[0] * reach, high, from.at[2] + from.front[2] * run + from.right[2] * reach], [size, size * 1.5, size * 5]);
        });
        spray.commit();
        const wet = clamp01((3.4 - at[1]) / 0.8);
        sea.update({weather: path.weather(t), boats: ([-1.35, 1.35]).map(side => ({track: s => { const p = path.flight.pose(Math.max(s, touch)); return [p.at[0] + p.right[0] * side, p.at[2] + p.right[2] * side]; }, length: 7, beam: 1.1 * wet, fade: 5}))}, t);
        own.refresh(at);
      },
      dispose() { for (const part of [...parts, sky, sea, shadow, own]) part.dispose(); },
    };
  },
};

/** 水上飞机：机头朝 -z，九米长 */
function createPlane(stage: Stage, put: (matter: Parameters<typeof createSolids>[1], ...spots: [at: V3, size?: V3, turn?: V3][]) => Solids) {
  const {three} = stage;
  /** 一圈一圈的截面连成一个壳。at 给第 r 圈第 s 个点 */
  const loft = (rings: number, spokes: number, at: (r: number, a: number) => V3) => {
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
  };
  /** 沿着 z 走的身子。rows 是 [z, 半宽, 半高, 中心多高]，中间补得很密 */
  const body = (rows: [number, number, number, number][]) => {
    const line = new three.CatmullRomCurve3(rows.map(([z, w, , y]) => new three.Vector3(w, y, z)), false, 'centripetal').getPoints(70);
    const tall = new three.CatmullRomCurve3(rows.map(([z, , h]) => new three.Vector3(h, 0, z)), false, 'centripetal').getPoints(70);
    return loft(71, 56, (r, a) => [Math.max(0.001, line[r]!.x) * Math.cos(a), line[r]!.y + Math.max(0.001, tall[r]!.x) * Math.sin(a), line[r]!.z]);
  };
  /** 一片翼，从左翼尖到右翼尖。rows 是半边的 [离中间多远, 前缘 z, 弦长, 厚, 多高] */
  const panel = (rows: [number, number, number, number, number][], half = false) => {
    const smooth = [0, 1, 2, 3, 4].map(k => curve(rows.map((_, i) => i), rows.map(row => row[k]!)));
    const fine = Array.from({length: 49}, (_, i) => smooth.map(one => one((i / 48) * (rows.length - 1))) as typeof rows[number]);   // 翼尖是圆的
    const all = half ? fine : [...fine.slice(1).reverse().map(([x, ...rest]) => [-x, ...rest] as typeof rows[number]), ...fine];
    return loft(all.length, 48, (r, a) => {
      const [x, lead, chord, thick, y] = all[r]!, u = (1 - Math.cos(a)) / 2, hump = 2.6 * Math.sqrt(u) * (1 - u) * thick * 0.5;
      return [x, y + (a < Math.PI ? hump : -hump * 0.55), lead + chord * u];
    });
  };
  const paint = {color: hex('#7c0d0b'), roughness: 0.26};
  const worn = 'vec4 g = ownNoise(.35), f = ownNoise(1.7); albedo *= .82 + .3*g.r; rough += .16*smoothstep(.5, .8, f.g);';
  const cream = 'vec3(.27, .25, .21)';
  const solids = [
    put({geometry: body([[-4.2, 0.4, 0.4, 0], [-4.05, 0.52, 0.54, 0], [-3.4, 0.6, 0.66, 0], [-2, 0.62, 0.74, 0.02], [-0.4, 0.58, 0.74, 0.06], [1.2, 0.44, 0.58, 0.12], [2.8, 0.25, 0.36, 0.2], [4.2, 0.09, 0.18, 0.28], [4.6, 0.02, 0.06, 0.3]]), ...paint,
      surface: `{ ${worn} albedo = mix(albedo, ${cream}, smoothstep(.01, 0., abs(vLocal.z - 1.75) - .16)); albedo = mix(albedo, vec3(.32, .31, .3), step(vLocal.z, -3.05)*.9); metal = mix(metal, .7, step(vLocal.z, -3.05));
        albedo *= 1. - .6*step(vLocal.z, -.4)*stripe(vLocal.z*1.05 + .3, .012); if (vLocal.z < -4.15) albedo = vec3(.01); }`}, [[0, 0, 0]]),
    put({geometry: panel([[0, -1.75, 2.3, 0.34, -0.42], [1.2, -1.68, 2.15, 0.3, -0.36], [3.4, -1.38, 1.7, 0.2, -0.12], [4.6, -1.12, 1.3, 0.14, 0.02], [5.15, -0.88, 0.9, 0.09, 0.08], [5.4, -0.6, 0.4, 0.04, 0.11]]), ...paint,
      surface: `{ ${worn} float x = abs(vLocal.x); albedo = mix(albedo, ${cream}, smoothstep(.012, 0., abs(x - 3.75) - .34)); albedo *= 1. - .5*stripe(x*1.6, .012); albedo *= 1. - .6*smoothstep(.02, .005, abs(vLocal.z - (.12 + .02*x)))*step(1.6, x); }`}, [[0, 0, 0]]),
    put({geometry: panel([[0, 3.35, 1.15, 0.12, 0.32], [1.2, 3.55, 0.9, 0.09, 0.34], [1.7, 3.72, 0.62, 0.06, 0.35], [1.9, 3.92, 0.28, 0.03, 0.35]]), ...paint, surface: `{ ${worn} }`}, [[0, 0, 0]]),
    put({geometry: panel([[0, 3.05, 1.5, 0.12, 0], [0.7, 3.4, 1.2, 0.1, 0], [1.25, 3.72, 0.85, 0.07, 0], [1.5, 3.98, 0.45, 0.04, 0]], true).rotateZ(Math.PI / 2), ...paint, surface: `{ ${worn} albedo = mix(albedo, ${cream}, step(abs(vLocal.y - .82), .17)); }`}, [[0, 0.24, 0]]),
    // 两只浮筒和撑杆
    put({geometry: body([[-3.7, 0.03, 0.05, 0.2], [-3.5, 0.2, 0.17, 0.14], [-2.6, 0.36, 0.32, 0.02], [-0.8, 0.38, 0.36, 0], [0.8, 0.33, 0.3, 0.03], [2.2, 0.18, 0.18, 0.1], [2.9, 0.03, 0.05, 0.16]]), ...paint, surface: `{ ${worn} albedo = mix(albedo, ${cream}, smoothstep(-.02, .0, -vLocal.y - .05)); }`}, [[-1.35, -1.85, 0]], [[1.35, -1.85, 0]]),
    put({geometry: new three.CylinderGeometry(0.055, 0.055, 1, 14).scale(0.6, 1, 1.5), color: hex('#8f8979'), roughness: 0.4}, ...[-1, 1].flatMap(side => [-1.55, 0.35].flatMap((z): [V3, V3, V3][] => [[[side * 1.02, -1.08, z], [1, 1.32, 1], [0, 0, side * 0.5]], [[side * 1.02, -1.08, z + 0.45], [1, 1.5, 1], [0.62, 0, side * 0.5]]]))),
    put({geometry: new three.CylinderGeometry(0.03, 0.03, 2.7, 10).rotateZ(Math.PI / 2), color: hex('#8f8979'), roughness: 0.4}, [[0, -1.72, -1.5]], [[0, -1.72, 0.75]]),
    // 座舱、风挡、人
    put({geometry: new three.TorusGeometry(0.34, 0.05, 14, 44).rotateX(Math.PI / 2).scale(1, 1, 1.45), color: hex('#3a2014'), roughness: 0.7}, [[0, 0.73, 0.35]]),
    put({geometry: new three.CylinderGeometry(0.33, 0.33, 0.06, 40).scale(1, 1, 1.42), color: [0.01, 0.008, 0.007], roughness: 0.9}, [[0, 0.72, 0.35]]),
    put({geometry: new three.SphereGeometry(0.4, 30, 16, Math.PI * 1.1, Math.PI * 0.8, 0.35, 1.1), thin: true, color: hex('#a9c6cf'), roughness: 0.06, surface: 'albedo *= .35; glow = uZenith*.35;'}, [[0, 0.62, 0.16]]),
    put({geometry: new three.SphereGeometry(0.19, 30, 22).scale(0.92, 1.1, 1), color: hex('#5a3520'), roughness: 0.6, surface: 'if (vLocal.z < -.09 && vLocal.y < .06) albedo = vec3(.5, .3, .2); if (abs(vLocal.y - .06) < .045 && vLocal.z < -.02) { albedo = vec3(.02); rough = .1; }'}, [[0, 0.98, 0.38]]),
    put({geometry: new three.SphereGeometry(0.3, 24, 14).scale(1, 0.7, 0.8), color: hex('#4a2c1a'), roughness: 0.8}, [[0, 0.74, 0.44]]),
    // 排气管、桨帽
    put({geometry: new three.CylinderGeometry(0.05, 0.06, 0.3, 14).rotateX(1.25), color: hex('#2b2724'), roughness: 0.6, metal: 0.6}, ...[-1, 1].flatMap(side => [0, 1, 2, 3].map((i): [V3, V3, V3] => [[side * 0.6, 0.12, -3.3 + i * 0.32], [1, 1, 1], [0, side * 0.35, 0]]))),
    put({geometry: body([[-0.55, 0.005, 0.005, 0], [-0.45, 0.12, 0.12, 0], [-0.2, 0.25, 0.25, 0], [0.05, 0.3, 0.3, 0]]), color: hex('#d8d2c4'), roughness: 0.18, metal: 0.8}, [[0, 0, -4.2]]),
  ];
  const blades = put({geometry: new three.BoxGeometry(0.17, 1.35, 0.03, 4, 24, 1).translate(0, 0.72, 0), color: hex('#3a2a1c'), roughness: 0.35, surface: 'albedo = mix(albedo, vec3(.8, .6, .1), step(1.22, vLocal.y));'}, ...[0, 1, 2].map((): [V3] => [[0, 0, -4.32]]));
  const LINKS = 22;
  const scarf = put({geometry: new three.BoxGeometry(0.2, 0.012, 1.08), color: hex('#a39c88'), roughness: 0.95}, ...[...Array(LINKS)].map((): [V3] => [[0, 0, 0]]));
  solids.push(blades, scarf);
  const group = new three.Group();
  for (const one of solids) group.add(one.mesh);
  return {
    group, solids,
    update(t: number) {
      for (let i = 0; i < 3; i += 1) blades.place(i, [0, 0, -4.32], [1, 1, 1], [0, 0, t * 47 + (i * Math.PI * 2) / 3]);
      blades.commit();
      // 围巾在风里抖：越往后甩得越开
      const at = (i: number): V3 => { const u = i / LINKS; return [0.1 + u * 0.3 * Math.sin(t * 13 - i * 0.55), 0.86 + u * 0.35 + u * 0.24 * Math.sin(t * 17 - i * 0.75), 0.5 + i * 0.1]; };
      for (let i = 0; i < LINKS; i += 1) {
        const [a, b] = [at(i), at(i + 1)], [x, y, z] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
        scarf.place(i, scale(add(a, b), 0.5), [1 - 0.25 * (i / LINKS), 1, Math.hypot(x, y, z)], [Math.atan2(-y, z), Math.atan2(x, Math.hypot(y, z)), 0.5 * Math.sin(t * 11 - i * 0.2)]);
      }
      scarf.commit();
    },
  };
}
