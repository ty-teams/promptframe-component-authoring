/**
 * 白汽漫过镜头：一杯热茶的汽越冒越大，迎面漫过来，满眼都是白；散开时是清晨的茶山，雾正从坡上退下去。
 *
 * 什么题目用它：东西和它的来处，眼前和远方，睡着和醒来。比硬切慢，适合要喘一口气的地方。
 * 接缝在哪：shot 变号的那一帧，两边都只剩白汽。接得住靠三样：
 *   全白只有五六帧，而且云不贴到镜头上，前后都隔着一段，看得见一团一团在动；整屏一片匀的白，观众会以为断了。
 *   两边白得一样。云里头照不到太阳，亮不亮全看天光，所以快盖满时把天光提到 white，换过去从 open 再放下来；
 *   打开和盖上不是同一个动作。盖上是迎面漫过来，打开是云顶沉到镜头底下，山尖先露出来，最后从谷里退干净。
 * 换成别的：黑烟、沙尘、海雾，改 white 的颜色。漫得多快改 cover 和 clear 两个时刻。
 *   云由 stage/billow.ts 画。layer 的 cover 写到 1 以上就一条缝都不留，盖满镜头的那一段要这样写。
 */
import type * as THREE from 'three';
import {createBillow, type Billow} from '../../stage/billow';
import {cinema, studio} from '../../stage/cinema';
import {add, ease, hex, mix, mix3, scale, seededRandom, type V3} from '../../stage/maths';
import {createSky} from '../../stage/sky';
import {createShadow, createSolids, type Solids} from '../../stage/solids';
import {clay, lacquer, velvet, wood, woven} from '../../stage/surfaces';
import {sunAt, type Timeline} from '../../stage/timeline';
import type {AirSettings, CameraPose, Light, Path, World} from '../../stage/types';

/** 屋里的光从左边的窗进来，山上的太阳也在左后方。white 和 open 是换的那一刻两边的光：盖上时在云深处，全靠天光；打开时在云顶底下，晒得到太阳，天光就给少些 */
const room: Light = {sun: sunAt(24, -64), sunColor: [3.4, 2.5, 1.6], zenith: [0.03, 0.036, 0.045], horizon: [0.11, 0.1, 0.09], glow: [0.2, 0.13, 0.07], fog: 0};
const white: Light = {sun: sunAt(22, -52), sunColor: [5.4, 4.1, 2.8], zenith: [0.72, 0.7, 0.67], horizon: [1.5, 1.4, 1.27], glow: [0.3, 0.2, 0.1], fog: 0};
const open: Light = {...white, sunColor: [3.3, 2.6, 1.8], zenith: [0.42, 0.42, 0.42], horizon: [0.86, 0.82, 0.76]};
const hill: Light = {sun: sunAt(19, -44), sunColor: [4.6, 3.3, 1.95], zenith: [0.06, 0.13, 0.27], horizon: [0.5, 0.47, 0.42], glow: [0.8, 0.5, 0.22], fog: 0.004};
const blend = (a: Light, b: Light, u: number): Light => ({
  sun: mix3(a.sun, b.sun, u), sunColor: mix3(a.sunColor, b.sunColor, u), zenith: mix3(a.zenith, b.zenith, u),
  horizon: mix3(a.horizon, b.horizon, u), glow: mix3(a.glow, b.glow, u), fog: mix(a.fog, b.fog, u),
});
const air: AirSettings = {haze: 0.0032, veil: 0.6, disc: 0, stars: 0};
const CUP: V3 = [0, 0, 0];

type Tea = Path & {weather(t: number): Billow; change: number};
const createPath = (timeline: Timeline): Tea => {
  const {when} = timeline;
  const change = Math.round(when('hill', 0) * 30) / 30;
  const cover = when('cup', 0.5);      // 白汽开始往镜头这边漫
  const clear = when('hill', 0.45);    // 退到谷底
  const cameraAt = (t: number, seenFrom = t): CameraPose => {
    if (seenFrom + 1e-4 < change) return {eye: [0.5 - t * 0.07, 1.62 - t * 0.03, 4.5 - t * 0.3], look: [0.12, 0.5, 0], up: [0, 1, 0], fov: 33, shot: 0};
    const s = t - change;
    return {eye: [2 - s * 0.5, 14.5 + s * 0.55, 34 - s * 1.5], look: [1 - s * 0.2, 5.6 + s * 0.35, -8], up: [0, 1, 0], fov: 40, shot: 1, near: 0.1, far: 3000};
  };
  return {
    timeline, change, cameraAt,
    lightAt: t => (t < change ? blend(room, white, ease(cover + 0.12, change - 0.2, t)) : blend(open, hill, ease(change, change + 0.6, t))),
    subjectAt: () => CUP,
    weather(t) {
      const {eye, shot} = cameraAt(t);
      if (shot === 0) {
        // 没有云的圆球往后退，云的边从茶杯后面漫过茶杯，再漫过镜头
        const u = Math.max(0, t - cover) / (change - 0.1 - cover);
        const [R, ahead] = [16, mix(10, 1.7, Math.min(1, u) ** 1.2)];
        return {
          wind: [0.25, 0, 0.55],
          layer: {bottom: -30, top: 6, cover: 1.5, puff: 1, shift: [3, 7], hole: {at: add(eye, scale([0.3, 0.12, 0.95], R - ahead)), radius: R}},
          plumes: [{from: [CUP[0], 0.7, CUP[2]], since: -20, width: mix(0.065, 0.2, ease(0.3, change, t)), rise: 0.95, spread: mix(0.17, 0.3, ease(0.3, change, t)), tint: [0.75, 0.75, 0.75], fade: mix(0.62, 1.6, ease(0.3, change, t))}],
        };
      }
      // 一开头镜头前面也空着一段，看得见云团；云顶马上沉下去，山尖先露出来
      const u = (t - change) / (clear - change);
      return {wind: [1.4, 0, 1.8], layer: {bottom: -60, top: mix(17.5, 1.6, 1 - Math.max(0, 1 - u) ** 3) - 2.4 * Math.max(0, t - clear), cover: mix(1.5, 1.2, ease(0.25, 1, u)), puff: 5, shift: [40, 12], hole: {at: eye, radius: 9}}};
    },
  };
};

export const world: World<Tea> = {
  story: {
    title: '一杯茶的来处', description: '热茶的白汽漫过镜头，散开是清晨的茶山。',
    beats: [{id: 'cup', seconds: 2.8, label: '一杯热茶，白汽漫过来'}, {id: 'hill', seconds: 3.6, label: '散开，是茶山的早晨'}],
    words: {}, narration: [],
    sound: {
      spaces: [{from: ['cup', 0], kind: 'cabin'}, {from: ['hill', 0], kind: 'field'}],
      layers: [{kind: 'air', from: ['cup', 0], to: ['cup', 1], gain: 0.5}, {kind: 'wind', from: ['cup', 0.45], to: ['hill', 0.6], gain: 0.7}, {kind: 'air', from: ['hill', 0], to: ['hill', 1], gain: 0.6}],
      hits: [{kind: 'drop', at: ['cup', 0.12], gain: 0.5}, {kind: 'whoosh', at: ['cup', 0.72], gain: 0.5}, {kind: 'chime', at: ['hill', 0.2], gain: 0.4}],
      sprinkles: [{kind: 'sparkle', from: ['hill', 0.3], to: ['hill', 1], perSecond: 3, gain: 0.2}],
      pads: [{from: ['cup', 0.2], to: ['hill', 1], notes: [146.8, 220, 293.7, 370], gain: 0.55}],
    },
  },
  air, createPath,
  look: cinema<Tea>({
    grade: {...studio, bloomFrom: 1.4, bloom: 0.26, contrast: 1.1, vignette: 0.24, saturation: 1.06}, air,
    extras: stage => ({
      volume: createBillow<Tea>(stage, (path, t) => path.weather(t)),
      focus: (path, t) => { const {eye, shot} = path.cameraAt(t); return {distance: Math.hypot(eye[0], eye[1] - 0.5, eye[2] - 0.3), blur: shot ? 0 : 0.42}; },
    }),
  }),

  build(stage) {
    const {three} = stage;
    const random = seededRandom(stage.seed);
    const sky = createSky(three, stage.noise, stage.air);
    const [table, hills] = [new three.Group(), new three.Group()];
    const parts: Solids[] = [];
    const put = (group: THREE.Group, matter: Parameters<typeof createSolids>[1], ...spots: [at: V3, size?: V3, turn?: V3][]) => {
      const part = createSolids(stage, {...matter, count: Math.max(1, spots.length)});
      spots.forEach((spot, i) => part.place(i, ...spot));
      part.commit();
      group.add(part.mesh);
      parts.push(part);
      return part;
    };
    const lathe = (points: [number, number][], smooth = 60) => new three.LatheGeometry(new three.SplineCurve(points.map(p => new three.Vector2(...p))).getPoints(smooth), 128);
    const tube = (points: V3[], thick: number) => new three.TubeGeometry(new three.CatmullRomCurve3(points.map(p => new three.Vector3(...p))), 60, thick, 20);

    // ------------------------------------------------------------ 茶桌
    const celadon = lacquer({color: hex('#8fb5a0'), scale: 1.4});
    const board = put(table, {geometry: new three.BoxGeometry(12, 0.3, 7), ...wood({color: hex('#54321d'), scale: 0.7})}, [[0, -0.155, -0.6]]);
    const cloth = put(table, {geometry: new three.BoxGeometry(2.9, 0.014, 5.4), ...woven({color: hex('#38505a'), scale: 0.9})}, [[-0.1, 0.002, 0], [1, 1, 1], [0, 0.16, 0]]);
    const cup = put(table, {geometry: lathe([[0, 0.07], [0.2, 0.07], [0.235, 0.075], [0.25, 0.12], [0.33, 0.2], [0.47, 0.42], [0.53, 0.66], [0.56, 0.72], [0.555, 0.745], [0.535, 0.755], [0.515, 0.742], [0.5, 0.66], [0.44, 0.43], [0.3, 0.22], [0, 0.17]], 120), thin: true, ...celadon}, [CUP]);
    const saucer = put(table, {geometry: lathe([[0, 0.012], [0.3, 0.012], [0.34, 0.03], [0.6, 0.075], [0.74, 0.13], [0.735, 0.145], [0.58, 0.095], [0.3, 0.06], [0, 0.055]], 90), ...celadon}, [CUP]);
    const tea = put(table, {geometry: new three.CircleGeometry(0.498, 96).rotateX(-Math.PI / 2), color: hex('#6d7a1c'), roughness: 0.09, surface: `
      float r = length(vLocal.xz); albedo = mix(albedo*.8, vec3(.42, .43, .1), smoothstep(.3, .51, r));
      n = normalize(n + vec3(vLocal.x, 0., vLocal.z)/max(r, .01)*.05*sin(r*34. - uTime*3.4)*smoothstep(.0, .2, r));`}, [[0, 0.655, 0]]);
    // 紫砂壶
    const purple = clay({color: hex('#6b3322'), scale: 1.6});
    const pot = put(table, {geometry: lathe([[0, 0], [0.42, 0], [0.5, 0.03], [0.74, 0.3], [0.78, 0.55], [0.62, 0.86], [0.4, 0.98], [0.37, 1], [0.37, 1.03], [0.3, 1.08], [0.1, 1.13], [0.06, 1.15], [0.06, 1.18], [0.11, 1.24], [0.08, 1.31], [0, 1.33]], 160), ...purple, roughness: 0.5}, [[-1.55, 0, -1.25]]);
    const limbs = [tube([[0.6, 0.4, 0], [0.9, 0.52, 0], [1.02, 0.78, 0], [1.2, 0.95, 0]], 0.09), tube([[-0.6, 0.78, 0], [-0.98, 0.95, 0], [-1.16, 0.62, 0], [-0.98, 0.28, 0], [-0.68, 0.27, 0]], 0.065)]
      .map(geometry => put(table, {geometry, ...purple, roughness: 0.5}, [[-1.55, 0, -1.25], [1, 1, 1], [0, -0.45, 0]]));
    const leafShape = new three.SphereGeometry(1, 24, 12).scale(0.13, 0.012, 0.032);
    const leaves = put(table, {geometry: leafShape, ...velvet({color: hex('#33471f'), scale: 3})}, ...Array.from({length: 26}, (): [V3, V3, V3] => { const [a, r] = [random() * 6.28, 0.42 * Math.sqrt(random())]; return [[1.55 + Math.cos(a) * r, 0.03 + 0.05 * random() * (1 - r), 0.35 + Math.sin(a) * r], [0.7 + random() * 0.6, 1, 0.8 + random() * 0.5], [random() * 0.4 - 0.2, random() * 6.28, random() * 0.4 - 0.2]]; }));
    // 窗：一格一格透着天光，虚在后面
    put(table, {geometry: new three.PlaneGeometry(13, 7.4), color: [0.02, 0.014, 0.01], roughness: 0.8, surface: /* glsl */ `{
      vec2 q = vLocal.xy*vec2(.62, .62); float bar = max(stripe(q.x, .09), stripe(q.y, .09)), post = step(4.7, abs(vLocal.x)) + step(vLocal.y, -2.2);
      glow = vec3(1.15, .98, .74)*(1. - bar)*(1. - min(post, 1.))*(.55 + .5*smoothstep(4., -4., vLocal.x))*(.75 + .4*noiseOn(vLocal*.5, vec3(0., 0., 1.)).r);
    }`}, [[0.4, 2.6, -5.2]]);

    // ------------------------------------------------------------ 茶山：茶垄顺着等高线绕，垄的位置跟着高度算，所以坡陡的地方密、平的地方疏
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
    const field = put(hills, {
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
    const bodies = put(hills, {geometry: lathe([[0, 0], [0.2, 0], [0.25, 0.3], [0.2, 0.75], [0.09, 0.95], [0, 0.98]], 20), color: [1, 1, 1], roughness: 0.9, pick: i => [...hex(['#b5432f', '#2f5f8a', '#d8d2c0', '#c78a2c', '#7a3b62'][i % 5]!), 0], surface: 'albedo = vPick.rgb;'}, ...PICKERS.map(([x, z], i): [V3, V3, V3] => [on(x, z, 0.35), [1, 1, 1], [0.35, i, 0]]));
    const hats = put(hills, {geometry: new three.ConeGeometry(0.42, 0.26, 32), color: hex('#d9b878'), roughness: 0.9}, ...PICKERS.map(([x, z], i): [V3, V3, V3] => [add(on(x, z, 1.42), [0.33 * Math.sin(i), 0, 0.33 * Math.cos(i)]), [1, 1, 1], [0.3, i, 0]]));
    const HOMES: [number, number, number, number][] = [[1.5, -14, 4.2, 0.3], [6, -18.5, 3.6, -0.2], [-2.6, -19.5, 3.4, 0.6]];
    const walls = put(hills, {
      geometry: new three.BoxGeometry(1, 1, 1), color: hex('#dcd6c6'), roughness: 0.95,
      surface: /* glsl */ `{
        vec2 q = abs(vLocal.z) > .499 ? vLocal.xy : vLocal.zy; float hole = step(abs(q.x), .075)*step(q.y, .08) + step(abs(abs(q.x) - .3), .07)*step(abs(q.y - .12), .085);
        albedo *= mix(.72, 1.05, noiseOn(vWorld*.35, n).r)*mix(.7, 1., smoothstep(-.5, -.1, vLocal.y)); albedo = mix(albedo, vec3(.05, .035, .025), min(hole, 1.));
      }`,
    }, ...HOMES.map(([x, z, w, turn]): [V3, V3, V3] => [on(x, z, 1.3), [w, 3.4, w * 0.7], [0, turn, 0]]));
    const gable = new three.CylinderGeometry(0.58, 0.58, 1, 3, 1).rotateZ(Math.PI / 2).rotateX(-Math.PI / 2).scale(1, 0.72, 1);
    gable.computeVertexNormals();
    const roofs = put(hills, {geometry: gable, color: hex('#2c2f33'), roughness: 0.8, surface: 'albedo *= .6 + .6*stripe(vLocal.x*14., .5);'}, ...HOMES.map(([x, z, w, turn]): [V3, V3, V3] => [on(x, z, 3 + w * 0.12), [w * 1.16, w * 0.62, w * 0.94], [0, turn, 0]]));
    const crown = new three.IcosahedronGeometry(1, 12);
    const bumps = crown.getAttribute('position');
    for (let i = 0; i < bumps.count; i += 1) { const [x, y, z] = [bumps.getX(i), bumps.getY(i), bumps.getZ(i)]; const k = 1 + 0.13 * Math.sin(x * 5 + 1) * Math.sin(y * 6) + 0.1 * Math.sin(z * 7 + x * 4) + 0.05 * Math.sin(y * 15 + z * 13); bumps.setXYZ(i, x * k, y * k, z * k); }
    crown.computeVertexNormals();
    const trees = put(hills, {geometry: crown, color: hex('#2f4a1c'), roughness: 0.9, surface: /* glsl */ `{
      vec4 leaf = noiseOn(vWorld*.42, n), tip = noiseOn(vWorld*1.4, n); float clump = leaf.g*.6 + tip.b*.5;
      albedo *= mix(.25, 1.9, smoothstep(.35, .8, clump)); n = bumped(bumped(n, vWorld*.42, .6), vWorld*1.4, .2);
    }`}, ...Array.from({length: 34}, (_, i): [V3, V3, V3] => {
      const [x, z] = i < 9 ? [-7 + i * 2.3 + random(), -23 - 3 * random()] : [(random() - 0.5) * 150, -55 - 60 * random()];
      const size = 1.5 + 1.3 * random();
      return [on(x, z, size * 0.9), [size, size * 1.25, size], [0, i, 0]];
    }));

    const small = [board, cloth, cup, saucer, tea, pot, ...limbs, leaves];
    const large = [field, bodies, hats, walls, roofs, trees];
    const shadow = createShadow(stage, [...small, ...large], {center: [0, 0.4, 0], reach: 4, size: 1536, soft: 0.03});
    shadow.cover(...small);
    const sunlit = createShadow(stage, large, {center: [0, 4, -12], reach: 42, size: 2048, soft: 0.01});
    sunlit.cover(...large);

    return {
      objects: [shadow.mesh, sunlit.mesh, sky.mesh, table, hills],
      update(path, t) {
        const before = t + 1e-4 < path.change;
        table.position.y = before ? 0 : -3000;   // 没轮到的沉到地底下
        hills.position.y = before ? -3000 : 0;
        shadow.refresh();
        sunlit.refresh();
      },
      dispose() { for (const part of [...parts, sky, shadow, sunlit]) part.dispose(); },
    };
  },
};
