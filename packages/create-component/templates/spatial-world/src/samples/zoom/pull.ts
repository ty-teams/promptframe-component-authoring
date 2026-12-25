/**
 * 从桌上一盏灯，一口气拉到一千多公里外：桌子、栈桥、小岛、群岛、整颗星球。
 * 主角是那盏灯：近处是一件东西，远处缩成一点，但在画面里总是最暖、最亮的一处，所以一直认得出。
 *
 * 坐标全照真实大小写，单位是米，灯在原点。摆进画面时由 rig.place 统一缩小。
 * 地面只有一张网：离灯越远格子越大，所以从栈桥看到星球都用它，不用换模型。
 */
import type * as THREE from 'three';
import {cinema, mixGrade, studio} from '../../stage/cinema';
import {ease, hex, mix, mix3, scale, seededRandom, type V3} from '../../stage/maths';
import {createSky} from '../../stage/sky';
import {createShadow, createSolids} from '../../stage/solids';
import {sunAt} from '../../stage/timeline';
import type {CameraKey, Path, World} from '../../stage/types';
import {createLogRig} from '../../stage/zoom';

/** 星球半径比真的小，四百万米以内就看得到弧线 */
const R = 350000;
const SEA = -2.1;
const LAMP: V3 = [0, 0.36, 0];

/** 机位：离灯多远、从哪边看（度）、从多高看（度） */
const from = (away: number, side: number, high: number): V3 => {
  const [a, h] = [(side * Math.PI) / 180, (high * Math.PI) / 180];
  return [LAMP[0] + Math.sin(a) * Math.cos(h) * away, LAMP[1] + Math.sin(h) * away, LAMP[2] + Math.cos(a) * Math.cos(h) * away];
};
const camera: CameraKey[] = [
  {beat: 'desk', at: 0, eye: from(1.15, 14, 9), look: LAMP, fov: 40},
  {beat: 'desk', at: 1, eye: from(1.02, 20, 11), look: LAMP, fov: 40}, // 先往前凑一点，再走
  {beat: 'pull', at: 0.16, eye: from(5.5, 36, 15), look: LAMP, fov: 42, roll: 2},
  {beat: 'pull', at: 0.36, eye: from(140, 64, 21), look: LAMP, fov: 46, roll: 5},
  {beat: 'pull', at: 0.6, eye: from(9000, 92, 27), look: LAMP, fov: 46, roll: 4},
  {beat: 'pull', at: 0.82, eye: from(330000, 112, 40), look: LAMP, fov: 42, roll: 0},
  {beat: 'space', at: 0, eye: from(1080000, 122, 38), look: [0, -230000, 0], fov: 40}, // 最后让星球落到画面中间
  {beat: 'space', at: 1, eye: from(1150000, 126, 38), look: [0, -240000, 0], fov: 40},
];

/** 固定的三维噪声，0 到 1。地形在 CPU 上算一次 */
const grid = (x: number, y: number, z: number) => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const noise3 = (x: number, y: number, z: number) => {
  const [i, j, k] = [Math.floor(x), Math.floor(y), Math.floor(z)];
  const [u, v, w] = [x - i, y - j, z - k].map(f => f * f * (3 - 2 * f)) as V3;
  const row = (b: number, c: number) => mix(grid(i, b, c), grid(i + 1, b, c), u);
  return mix(mix(row(j, k), row(j + 1, k), v), mix(row(j, k + 1), row(j + 1, k + 1), v), w);
};
/** 换一组数就换一套海陆。这一组，灯正好落在一片群岛中间 */
const SHIFT = [36.64, 27.72, 23.36] as const;
/** 灯所在的小岛 */
const ISLET = {x: -112, z: -62, wide: 34, high: 17};
/** 海拔。grain 是这里的网格有多大，比它更细的起伏不算，算了也只会变成锯齿 */
function heightAt(x: number, y: number, z: number, grain: number) {
  const away = Math.hypot(x, z);
  let land = -0.16 - 0.45 * (1 - ease(500, 2600, away)); // 灯的四周留出海面
  let weight = 1;
  for (let size = 160000; size > Math.max(grain * 2.5, 200); size *= 0.48) {
    land += weight * (noise3(x / size + SHIFT[0], y / size + SHIFT[1], z / size + SHIFT[2]) - 0.5) * 2;
    weight *= 0.52;
  }
  const islet = Math.exp(-((x - ISLET.x) ** 2 + (z - ISLET.z) ** 2) / (2 * ISLET.wide ** 2)) * (0.82 + 0.36 * noise3(x / 24, 3, z / 24));
  return Math.max(0, land * mix(700, 5200, ease(2000, 90000, away))) + Math.max(0, islet * ISLET.high * 1.35 - 4.2);
}

function planetGeometry(three: typeof THREE) {
  const [RINGS, SPOKES] = [470, 256];
  const position = new Float32Array((RINGS + 1) * (SPOKES + 1) * 3);
  const index: number[] = [];
  for (let i = 0; i <= RINGS; i += 1) {
    const away = i ? 1.5 * (2.5 * R / 1.5) ** ((i - 1) / (RINGS - 1)) : 0;
    const bend = away / R;
    for (let k = 0; k <= SPOKES; k += 1) {
      const a = (k / SPOKES) * Math.PI * 2;
      const [x, z] = [Math.sin(bend) * Math.cos(a), Math.sin(bend) * Math.sin(a)];
      const drop = -2 * Math.sin(bend / 2) ** 2; // cos - 1，写成这样近处才准
      const high = heightAt(x * R, drop * R, z * R, away * 0.03);
      position.set([x * (R + high), SEA + drop * R + high * (1 + drop), z * (R + high)], (i * (SPOKES + 1) + k) * 3);
      if (i < RINGS && k < SPOKES) {
        const p = i * (SPOKES + 1) + k;
        index.push(p, p + 1, p + SPOKES + 1, p + 1, p + SPOKES + 2, p + SPOKES + 1);
      }
    }
  }
  const geometry = new three.BufferGeometry();
  geometry.setAttribute('position', new three.BufferAttribute(position, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

/** 灯照出来的光：桌上、栈桥上的东西都加上它 */
const GLOW = /* glsl */ `
  vec3 lamp(vec3 p, vec3 n){ vec3 d = vec3(0., .43, 0.) - p; float r = length(d); d /= r;
    float under = smoothstep(.42, .72, d.y) + .03;
    return vec3(1., .56, .22)*1.5*max(dot(n, d), 0.)*under/(.03 + r*r); }`;
const WOOD = 'vec4 g = noiseOn(vLocal*vSize/vUnit*vec3(.35, 3., 3.) + vPick.xyz, nHome); albedo *= .5 + .9*g.g; glow = albedo*lamp(vHome, nHome);';

type PullPath = Path & {rig: ReturnType<typeof createLogRig>; /** 出大气层多少，0 到 1 */ spaceAt(t: number): number};
const evening = {...studio, exposure: 1.05, bloom: 0.45, bloomFrom: 1.1, contrast: 1.12, shadows: [0.92, 0.98, 1.12] as V3, highlights: [1.04, 1, 0.95] as V3, tone: 0};
const space = {...evening, exposure: 1.15, contrast: 1.2, vignette: 0.1};

export const world: World<PullPath> = {
  story: {
    title: '一盏灯', description: '从桌上的一盏灯，一直拉到看见整颗星球。',
    beats: [{id: 'desk', seconds: 1.1, label: '桌上的灯'}, {id: 'pull', seconds: 6.6, label: '一路往后拉'}, {id: 'space', seconds: 2.1, label: '停在星球外面，灯还亮着'}],
    words: {}, narration: [],
    sound: {
      layers: [{kind: 'waves', from: ['desk', 0], to: ['pull', 0.5], gain: 0.5}, {kind: 'wind', from: ['pull', 0], to: ['pull', 1], gain: 0.6, follow: 1}],
      hits: [{kind: 'whoosh', at: ['pull', 0.08], gain: 0.6}], sprinkles: [], pads: [{from: ['pull', 0.5], to: ['space', 1], notes: [98, 147, 220], gain: 0.5}],
    },
  },
  air: {haze: 0.03, veil: 0.5, disc: 0, stars: 0.5},
  look: cinema({grade: (t, path) => mixGrade(evening, space, path.spaceAt(t))}),
  createPath(timeline) {
    const rig = createLogRig(timeline, camera);
    const spaceAt = (t: number) => ease(Math.log(2e4), Math.log(5e5), Math.log(rig.distanceAt(t)));
    return {
      timeline, rig, spaceAt, cameraAt: rig.cameraAt,
      lightAt: t => {
        const out = spaceAt(t);
        const dark = ease(Math.log(6e3), Math.log(1.2e5), Math.log(rig.distanceAt(t))); // 天先暗下来，再看见星球
        return {
          sun: sunAt(mix(4, 6, out), mix(-46, -28, out)), sunColor: mix3([2.6, 1.25, 0.5], [4.6, 4.2, 3.7], out), fog: 0,
          zenith: mix3([0.014, 0.034, 0.085], [0.0015, 0.002, 0.004], dark), horizon: mix3([0.2, 0.13, 0.15], [0.004, 0.006, 0.012], dark), glow: mix3([0.9, 0.36, 0.1], [0, 0, 0], dark),
        };
      },
    };
  },
  build(stage) {
    const {three, noise, air} = stage;
    const random = seededRandom(stage.seed);
    const outer = {value: 0};
    let narrow = 1; // 画面窄的时候，最后再退远一些，整颗星球才放得下
    const box = new three.BoxGeometry(1, 1, 1);
    const cylinder = new three.CylinderGeometry(1, 1, 1, 40);
    const turned = (points: [number, number][], parts = 64) => new three.LatheGeometry(points.map(([x, y]) => new three.Vector2(x, y)), parts);

    // ------------------------------------------------------------ 桌上
    const wood = createSolids(stage, {geometry: box.clone(), count: 9, color: hex('#8a5230'), roughness: 0.55, declare: GLOW, surface: WOOD});
    wood.place(0, [0.12, -0.02, 0], [1.5, 0.04, 0.72]);
    [[-0.58, -0.3], [0.82, -0.3], [-0.58, 0.3], [0.82, 0.3]].forEach(([x, z], i) => wood.place(1 + i, [x!, -0.4, z!], [0.05, 0.74, 0.05]));
    wood.place(5, [0.15, -0.34, -0.62], [0.46, 0.04, 0.42]); // 椅子
    wood.place(6, [0.15, 0.02, -0.82], [0.46, 0.34, 0.03]);
    wood.place(7, [-0.05, -0.4, -0.8], [0.04, 0.8, 0.04]);
    wood.place(8, [0.35, -0.4, -0.8], [0.04, 0.8, 0.04]);
    const lampParts = createSolids(stage, {geometry: cylinder.clone(), count: 4, color: hex('#c8963c'), metal: 1, roughness: 0.28, declare: GLOW, surface: 'glow = albedo*lamp(vHome, nHome)*.5;'});
    lampParts.place(0, [0, 0.012, -0.1], [0.085, 0.024, 0.085]);
    lampParts.place(1, [0, 0.27, -0.1], [0.009, 0.5, 0.009]);
    lampParts.place(2, [0, 0.52, -0.045], [0.008, 0.12, 0.008], [1.35, 0, 0]);
    lampParts.place(3, [0, 0.505, 0], [0.024, 0.04, 0.024]);
    const shade = createSolids(stage, {
      geometry: turned([[0.17, 0], [0.06, 0.125], [0.03, 0.13]]), color: hex('#e0341c'), roughness: 0.4, thin: true,
      surface: 'if (gl_FrontFacing) glow = albedo*vec3(1., .7, .5)*(.5 + .9*(1. - smoothstep(0., .13, vLocal.y))); else { albedo = vec3(.95, .85, .7); glow = vec3(1., .55, .2)*(1.2 + 14.*vLocal.y); }',
    });
    shade.place(0, [0, 0.37, 0]);
    const bulb = createSolids(stage, {geometry: new three.SphereGeometry(0.036, 32, 24), color: [1, 0.8, 0.5], surface: 'glow = vec3(1., .66, .3)*9.;'});
    bulb.place(0, [0, 0.415, 0]);
    const books = createSolids(stage, {
      geometry: box.clone(), count: 5, color: [1, 1, 1], roughness: 0.7, pick: i => [i, 0, 0, 0], declare: GLOW,
      surface: `albedo = vPick.x < .5 ? vec3(.03, .12, .2) : vPick.x < 1.5 ? vec3(.7, .5, .12) : vPick.x < 2.5 ? vec3(.5, .06, .05) : vPick.x < 3.5 ? vec3(.05, .2, .14) : vec3(.86, .82, .72);
        if (abs(vLocal.y) < .4 && (vLocal.x > .485 || abs(vLocal.z) > .485)) albedo = vec3(.8, .74, .6)*(.8 + .2*stripe(vLocal.y*24., .5));
        glow = albedo*lamp(vHome, nHome);`,
    });
    ([[0.42, 0.018, -0.08, 0.26, 0.036, 0.2, 0.2], [0.43, 0.052, -0.08, 0.24, 0.032, 0.18, -0.12], [0.42, 0.084, -0.07, 0.22, 0.032, 0.17, 0.34], [0.41, 0.113, -0.08, 0.2, 0.026, 0.15, 0.05], [0.07, 0.003, 0.2, 0.21, 0.004, 0.28, -0.3]] as const)
      .forEach(([x, y, z, w, h, d, turn], i) => books.place(i, [x, y, z], [w, h, d], [0, turn, 0]));
    const mug = createSolids(stage, {geometry: turned([[0, 0.004], [0.036, 0], [0.04, 0.01], [0.042, 0.095], [0.038, 0.095], [0.036, 0.075], [0, 0.075]]), color: hex('#e9e2d2'), roughness: 0.3, thin: true, declare: GLOW, surface: 'if (vLocal.y > .07 && length(vLocal.xz) < .037) albedo = vec3(.09, .035, .012); glow = albedo*lamp(vHome, nHome);'});
    mug.place(0, [-0.27, 0, 0.12]);

    // ------------------------------------------------------------ 栈桥和小岛
    const HEAD = Math.atan2(-ISLET.z, ISLET.x); // 栈桥朝小岛伸过去
    const pier = createSolids(stage, {
      geometry: box.clone(), color: hex('#7a5a40'), roughness: 0.8, declare: GLOW,
      surface: `vec3 q = vLocal*vSize/vUnit; float seam = stripe(q.x/.16, .06); vec4 g = homeNoise(1.7); albedo *= (.45 + .6*fract(sin(floor(q.x/.16)*78.2)*43758.5)*fadeDetail(q.x/.16) + .3*g.b)*(1. - .85*seam);
        float post = 7.; vec2 lantern = vec2(mod(q.x + 3.5, post) - 3.5, abs(q.z) - 1.35); glow = albedo*(lamp(vHome, nHome) + vec3(1., .5, .18)*.9/(.12 + dot(lantern, lantern))*step(q.x, 24.));`,
    });
    const along = (away: number, y: number, off = 0): V3 => [Math.cos(HEAD) * away + Math.sin(HEAD) * off, y, -Math.sin(HEAD) * away + Math.cos(HEAD) * off];
    pier.place(0, along(30, -0.84), [66, 0.14, 3], [0, HEAD, 0]);
    const posts = createSolids(stage, {geometry: cylinder.clone(), count: 38, color: hex('#4a3526'), roughness: 0.9});
    const lanterns = createSolids(stage, {geometry: new three.SphereGeometry(1, 20, 16), count: 18, color: [1, 0.7, 0.35], surface: 'glow = vec3(1., .5, .16)*5.;'});
    for (let i = 0; i < 38; i += 1) posts.place(i, along(-1.5 + Math.floor(i / 2) * 3.5, i % 4 < 2 ? -0.9 : -1.6, i % 2 ? 1.42 : -1.42), [0.07, i % 4 < 2 ? 2.3 : 1.6, 0.07]);
    for (let i = 0; i < 18; i += 1) lanterns.place(i, along(5.5 + Math.floor(i / 2) * 7, 0.36, i % 2 ? 1.42 : -1.42), [0.1, 0.13, 0.1]);

    const gable = new three.Shape([[-0.5, 0], [0.5, 0], [0.5, 0.62], [0, 1], [-0.5, 0.62]].map(([x, y]) => new three.Vector2(x!, y!)));
    const houses = createSolids(stage, {
      geometry: new three.ExtrudeGeometry(gable, {depth: 1.35, bevelEnabled: false}).translate(0, 0, -0.67), count: 64, color: [0.62, 0.55, 0.47], roughness: 0.85,
      surface: `vec3 q = vLocal*vSize/vUnit; if (nHome.y > .3) { albedo = mix(vec3(.2, .055, .035), vec3(.1, .08, .09), step(.6, vPick.x)); albedo *= .75 + .4*stripe(q.y/.3, .5); }
        else { float side = step(.5, abs(vLocal.x)*1.001); float along = mix(q.x, q.z, side); vec2 cell = vec2(along/1.5, q.y/2.3); float on = step(.35, fract(sin(dot(floor(cell) + floor(vPick.yz*40.), vec2(12.99, 78.2)))*43758.5));
          float pane = stripe(cell.x + .2, .4)*stripe(cell.y - .3, .42)*step(vLocal.y, .62); glow = vec3(1., .52, .18)*2.6*pane*on; }`,
    });
    const trees = createSolids(stage, {geometry: turned([[0, 0], [0.34, 0.08], [0.2, 0.42], [0.25, 0.44], [0.1, 0.74], [0.13, 0.75], [0, 1]], 9), count: 420, color: hex('#2f4a2a'), roughness: 0.95, surface: 'albedo *= .6 + .8*vPick.x;'});
    const scatter = (inner: number, wide: number): V3 => {
      for (;;) {
        const [a, r] = [random() * Math.PI * 2, inner + wide * Math.sqrt(random())];
        const [x, z] = [ISLET.x + Math.cos(a) * r, ISLET.z + Math.sin(a) * r];
        const high = heightAt(x, 0, z, 3);
        if (high > 1.1) return [x, SEA + high - 0.35, z];
      }
    };
    for (let i = 0; i < 64; i += 1) {
      const size = 3.2 + 2.2 * random();
      houses.place(i, scatter(6, 50), [size, size * 1.05, size], [0, Math.round(random() * 5) * 0.63, 0]);
    }
    for (let i = 0; i < 420; i += 1) {
      const size = 3 + 4.5 * random();
      trees.place(i, scatter(0, 62), [size, size * 1.25, size]);
    }

    // ------------------------------------------------------------ 海、群岛、星球：一张网
    const planet = createSolids(stage, {
      geometry: planetGeometry(three), color: [0.004, 0.018, 0.032], roughness: 0.14, uniforms: {uOut: outer},
      declare: /* glsl */ `uniform float uOut;
        /** 一张噪声贴图铺 size 米。画面里铺得太密会看出重复的格子，提前换成平均值，由更大的一层接上 */
        vec4 layer(float size){ return mix(homeNoise(1./size), vec4(.5), smoothstep(.0025, .009, length(fwidth(vHome))/size)); }
        float seen(float size){ return 1. - smoothstep(.0025, .009, length(fwidth(vHome))/size); }
        /** 云有多厚。先用大的噪声把坐标搅弯，云才会打旋、拉丝 */
        float cover(vec3 p, vec3 up){
          vec3 q = p*vec3(1., 1.7, 1.); q += (noiseOn(q*.4, up).rgb - .5)*.36;
          vec4 a = noiseOn(q*.7, up), b = noiseOn(mix(p, q, .4)*3.1, up), c = noiseOn(p*11., up);   // 细处少搅一点，不然像油彩
          return smoothstep(.52, .84, a.r*.45 + a.g*.4 + .08 + (b.g - .5)*.36 + (b.b - .5)*.22 + (c.g - .5)*.2); }
        /** 一格一盏灯，格子小过像素时化成平均亮度 */
        float town(vec2 p, float size, float most){ vec2 q = p/size, id = floor(q); vec3 h = fract(sin(vec3(dot(id, vec2(127.1, 311.7)), dot(id, vec2(269.5, 183.3)), dot(id, vec2(419.2, 371.9))))*43758.5);
          vec2 d = fract(q) - .25 - .5*h.xy; float dot_ = exp(-dot(d, d)*90.)*step(1. - most, h.z); float px = length(fwidth(q));
          return mix(most*.035, dot_, fadeDetail(q*2.))*26.*smoothstep(.012, .09, px); }   // 格子在画面里太大时不要，否则灯会变成一团团`,
      surface: /* glsl */ `
        vec2 p = vHome.xz; float r2 = dot(p, p);
        float high = r2 < 4e7 ? vHome.y - (${SEA.toFixed(1)}) + r2*${(0.5 / R).toExponential(6)} : length(vHome + vec3(0., ${(R - SEA).toFixed(1)}, 0.)) - ${R.toFixed(1)};
        vec4 huge = layer(190000.) + (layer(640000.) - .5)*uOut, far = layer(31000.), mid = layer(4300.), some = layer(410.), near = layer(47.);
        float blur = sqrt(r2)*4e-5 + fwidth(high), land = smoothstep(.12, .9 + blur, high + (near.g - .5)*1.2 - blur*.25 - homeNoise(1./30000.).g*450.*uOut);   // 岸线至少一个像素宽，才不起锯齿
        float peak = smoothstep(2500., 3300., high + (mid.g - .5)*900. + (homeNoise(1./90000.).b*1.5 + homeNoise(1./26000.).g*.5 - 1.)*1400.);
        vec3 ground = mix(vec3(.045, .06, .022), vec3(.13, .1, .055), smoothstep(.38, .62, (huge.g + far.g + mid.g + some.g)*.25));
        ground = mix(ground, vec3(.34, .27, .17), (1. - smoothstep(.6, 2.2, high))*.8);        // 沙滩
        ground = mix(ground*(.35 + .5*near.b + .5*some.b + .4*far.b), vec3(.5, .54, .6), peak);
        albedo = mix(mix(albedo, vec3(.01, .07, .08), smoothstep(-.4, .5, mid.g - .55)*.5), ground, land);   // 海水深浅不一
        rough = mix(.13 + .18*uOut, .95, land);
        vec3 swell = n; float size = 4.3;
        for (int i = 0; i < 5; i++) { swell = homeBump(swell, 1./size, size*.022*seen(size)); size *= 6.1; }   // 每种远近都有一层看得清的浪
        n = mix(swell, homeBump(n, 1./410., 24.*seen(410.)), land);
        // 城镇：靠海、地势低、连成片。远看是一张发光的网
        float web = 1. - smoothstep(0., .07, abs(mix(far.g, huge.g, uOut) - .5));
        float crowd = land*(1. - smoothstep(300., 1900., high))*smoothstep(.55, .9, mix(far.b, huge.b, uOut)*.8 + web*.4)*smoothstep(4e5, 2e6, r2);
        glow = vec3(1., .72, .4)*crowd*(town(p, 90., .5)*.5 + town(p, 900., .6)*.7 + town(p, 6500., .5)*1.1)*(1. - .5*uOut) + albedo*vec3(.012, .02, .04)*uOut;
        // 从外面看：云和一圈大气
        if (uOut > 0.) {
          vec3 up = normalize(vHome + vec3(0., ${(R - SEA).toFixed(1)}, 0.)); float open = uOut*smoothstep(1.5e4, 9e4, sqrt(r2) + (far.r - .5)*6e4);   // 灯的上空没有云
          float cloud = cover(up, up)*open, shade = cover(up + uSun*.022, up)*open;      // 朝太阳挪一点再看一次：那里有云，这里就在影子里
          albedo *= 1. - .6*shade;
          albedo = mix(albedo, vec3(.5, .52, .55)*(1.25 - .75*shade), cloud); rough = mix(rough, 1., cloud); n = normalize(mix(n, up, cloud*.8)); glow *= 1. - cloud*.9;
        }
        float rim = pow(1. - max(dot(n, normalize(cameraPosition - vWorld)), 0.), 3.5), day = smoothstep(-.25, .3, dot(n, uSun));
        glow *= 1. - .9*uOut*smoothstep(-.05, .2, dot(n, uSun));   // 白天那一面不亮灯
        glow += vec3(.16, .42, 1.)*rim*uOut*(.05 + 1.5*day);`,
    });
    /** 天空背景只在地平线以上有星星，到了太空要四面都有，所以真的摆一圈 */
    const stars = createSolids(stage, {geometry: new three.IcosahedronGeometry(1, 1), count: 900, color: [1, 1, 1], uniforms: {uOut: outer}, declare: 'uniform float uOut;', surface: 'glow = mix(vec3(.6, .75, 1.), vec3(1., .8, .6), vPick.x)*(.15 + 2.2*pow(vPick.y, 6.))*uOut;'});
    for (let i = 0; i < 900; i += 1) {
      const [y, a, size] = [random() * 2 - 1, random() * Math.PI * 2, 14000 + 14000 * random()];
      const flat = Math.sqrt(1 - y * y);
      stars.place(i, scale([Math.cos(a) * flat, y, Math.sin(a) * flat], 3e7), [size, size, size]);
    }
    const sky = createSky(three, noise, air);

    /** 灯远得看不见以后，由这颗星替它亮着：在画面里的大小不变 */
    const spark = new three.Mesh(new three.PlaneGeometry(1, 1), new three.ShaderMaterial({
      uniforms: {uOn: {value: 0}, uWide: {value: 0.1}, uAspect: {value: 1}}, transparent: true, depthTest: false, depthWrite: false, blending: three.AdditiveBlending,
      vertexShader: 'uniform float uWide; uniform float uAspect; varying vec2 vAt; void main(){ vAt = position.xy*2.; vec4 p = projectionMatrix*viewMatrix*vec4(modelMatrix[3].xyz, 1.); gl_Position = vec4(p.xy + position.xy*uWide*vec2(1./uAspect, 1.)*p.w, p.zw); }',
      fragmentShader: `uniform float uOn; varying vec2 vAt; void main(){ float r = length(vAt); vec2 a = abs(vAt);
        float star = exp(-r*r*900.)*9. + .05/(r*r*60. + .06)*smoothstep(1., .3, r) + .5*exp(-a.y*90. - a.x*5.5) + .5*exp(-a.x*90. - a.y*5.5);
        gl_FragColor = vec4(vec3(1., .34, .08)*star*uOn, 1.); }`,
    }));
    spark.frustumCulled = false;

    /** 海上的渔船，一船一灯。越远的越大，免得小过一个像素 */
    const boats = createSolids(stage, {geometry: new three.SphereGeometry(1, 10, 8), count: 130, color: [1, 1, 1], surface: 'glow = vec3(1., .72, .4)*(1.5 + 4.*vPick.x);'});
    for (let i = 0; i < 130; i += 1) {
      const [a, r] = [random() * Math.PI * 2, 160 * 40 ** random()];
      const [x, z] = [Math.cos(a) * r, Math.sin(a) * r];
      const size = heightAt(x, 0, z, r * 0.03) > 0 ? 0 : 0.35 + r * 0.0022;
      boats.place(i, [x, SEA - (r * r) / 2 / R + size + 0.4, z], [size, size, size]);
    }

    const things = [wood, lampParts, shade, bulb, books, mug, pier, posts, lanterns, houses, trees, planet, boats, stars];
    const shadow = createShadow(stage, [wood, lampParts, shade, books, mug, posts, houses, trees], {center: [0, 0, 0], reach: 1.1, size: 2048, soft: 0.015});
    shadow.cover(...things);
    const everything = new three.Group().add(...things.map(one => one.mesh));
    return {
      objects: [shadow.mesh, sky.mesh, everything],
      front: [spark],
      update(path, t) {
        path.rig.place(t, everything);
        const back = mix(1, narrow, path.spaceAt(t));
        everything.scale.multiplyScalar(back);
        everything.position.multiplyScalar(back);
        everything.updateMatrix();
        spark.position.set(...LAMP).applyMatrix4(everything.matrix);
        outer.value = path.spaceAt(t);
        air.uniforms.uAir.value.set(0.03, 0.5 * (1 - outer.value), 0, 0.3 + outer.value);
        const away = Math.log10(path.rig.distanceAt(t));
        spark.material.uniforms.uOn!.value = ease(1.1, 2.1, away) * mix(1.5, 1.8, ease(2.4, 5, away));
        spark.material.uniforms.uWide!.value = mix(0.3, 0.42, ease(2, 5, away));
        shadow.refresh();
      },
      resize(width, height) {
        spark.material.uniforms.uAspect!.value = width / height;
        narrow = Math.min(1, (width / height) * 1.3);
      },
      dispose() { for (const part of [...things, sky, shadow, spark.geometry, spark.material, box, cylinder]) part.dispose(); },
    };
  },
};
