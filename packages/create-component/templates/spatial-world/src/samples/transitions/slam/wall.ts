/**
 * 被轰开一道口子的老城墙，和一颗刚落下来的石弹。一个单位一米，石弹落在原点，城墙在 z = -13 那一带。
 *
 *   const siege = createSiege(stage);        objects: siege.meshes      siege.solids 交给 createShadow
 *   siege.update(s, up, rock);               s 是离落地几秒，up、rock 是 slam.ts 的 dropped 给的
 *
 * 墙是五层石头、三层红砖一道道砌的，画在 MASONRY 里；石弹、翘起来的石板、崩出去的碎石各是一个函数，都能单独拿走。
 */
import type * as THREE from 'three';
import {clamp01, curve, ease, hex, mix, seededRandom, type V3} from '../../../stage/maths';
import {createSolids, type Solids} from '../../../stage/solids';
import type {Stage} from '../../../stage/types';

export const BALL = 0.42;
/** 五层石头、三层红砖。每块深浅不一，缝里暗，雨水往下淌的黑印子 */
const MASONRY = /* glsl */ `{
  vec3 m = normalize(vOwnN); bool side = abs(m.x) > abs(m.z); float along = side ? vWorld.z : vWorld.x, y = vWorld.y;
  float band = mod(y, 2.6), red = step(1.95, band); vec2 size = mix(vec2(.92, .39), vec2(.42, .1083), red);
  float row = floor(y/size.y + .001), cx = along/size.x + .5*mod(row, 2.) + .13*sin(row*7.); vec2 f = vec2(fract(cx), fract(y/size.y + .001)), edge = (.5 - abs(f - .5))*size;
  vec3 luck = dice(vec3(floor(cx), row, red)); float foot = max(length(dFdx(vWorld)), length(dFdy(vWorld))), joint = mix(.014, .018, red), gap = (1. - smoothstep(joint, joint + .01 + foot, min(edge.x, edge.y)))*joint/(joint + foot*.5);
  vec4 big = noiseOn(vWorld*.045, n), mid = noiseOn(vWorld*.35, n), fine = noiseOn(vWorld*2.4, n), wash = noiseOn(vec3(vWorld.x, vWorld.y*.06, vWorld.z)*.5, n);
  vec3 lime = mix(vec3(.17, .145, .112), vec3(.31, .27, .21), luck.x*.6 + mid.g*.4), clay = mix(vec3(.16, .062, .04), vec3(.28, .12, .075), luck.x);
  albedo = mix(lime, clay, red)*(.72 + .5*big.r)*(.84 + .3*fine.b);
  albedo = mix(albedo, vec3(.15, .13, .105)*(.7 + .4*fine.g), gap);                       // 灰缝
  float lost = smoothstep(.62, .7, mid.b*.6 + big.g*.4); albedo = mix(albedo, vec3(.20, .165, .125)*(.6 + .7*fine.g), lost*.85);      // 面石掉了，露出里面的碎石灰浆
  albedo *= 1. - .26*smoothstep(.5, .8, wash.g)*smoothstep(1., .2, m.y);
  albedo = mix(albedo, vec3(.11, .115, .05), .5*smoothstep(.55, .8, mid.a)*smoothstep(3., 0., y));
  rough = .95; n = bumped(bumped(n, vWorld*.35, .05 + .12*lost), vWorld*2.4, .01 + .016*gap + .01*lost);
}`;

export function createSiege(stage: Stage) {
  const {three} = stage, random = seededRandom(stage.seed + 1453), solids: Solids[] = [];
  const keep = (one: Solids) => { one.commit(); solids.push(one); return one; };
  /** 一块不圆的石头 */
  const lump = (detail: number, rough: number, seed: number) => {
    const geometry = new three.IcosahedronGeometry(1, detail), at = geometry.getAttribute('position') as THREE.BufferAttribute, p = new three.Vector3();
    for (let i = 0; i < at.count; i += 1) { p.fromBufferAttribute(at, i); const k = 1 + rough * (Math.sin(p.x * 3.1 + seed) * Math.sin(p.y * 3.7 + seed * 2) + 0.6 * Math.sin(p.z * 6.3 + p.x * 4.1 + seed) * Math.sin(p.y * 7.7)); at.setXYZ(i, p.x * k, p.y * k, p.z * k); }
    if (detail < 8) geometry.computeVertexNormals();   // 小石头有棱有角；圆的石弹照球面算
    return geometry;
  };

  // ---------------------------------------------------------------- 城墙、两座方塔、垛口
  type Slab = [at: V3, size: V3, turn?: V3];
  const slabs: Slab[] = [], Z = -13;
  const teeth = (from: V3, to: V3, y: number, deep: number) => { const long = Math.hypot(to[0] - from[0], to[2] - from[2]), n = Math.max(1, Math.round(long / 2.1)), way = Math.atan2(-(to[2] - from[2]), to[0] - from[0]); for (let i = 0; i < n; i += 1) { const u = (i + 0.5) / n; slabs.push([[mix(from[0], to[0], u), y + 0.65, mix(from[2], to[2], u)], [1.15, 1.3, deep], [0, way, 0]]); } };
  // 口子：一条条半米宽的墙，高低照 RUIN 走，断口齐着一层层石头，参差不齐
  const RUIN = curve([-12, -7.6, -6, -4.6, -3.3, -2.2, 0, 3, 4.2, 5.2, 6.2, 7.6, 9, 12], [9.2, 9.2, 8.6, 7.2, 4.6, 2.2, 1.3, 1.5, 3.2, 5.2, 6.6, 8.3, 9.2, 9.2]), STEP = 0.46;
  for (let x = -9.2; x < 10.6; x += STEP) for (const [back, deep] of [[1.05, 1], [0, 1.2], [-1.1, 1]] as const) {     // 前中后三层，里面那层塌得慢一点，断口才有厚薄
    const full = RUIN(x), torn = clamp01((9.1 - full) / 2), high = Math.max(0.39, Math.round((full + torn * (2.6 * random() - 1.5 - 0.35 * Math.abs(back))) / 0.39) * 0.39);
    slabs.push([[x, high / 2, Z + back + torn * 0.16 * (random() - 0.5)], [STEP, high, deep]]);
  }
  for (const [a, b] of [[-19, -9.4], [10.5, 20]] as const) slabs.push([[(a + b) / 2, 4.6, Z], [b - a, 9.2, 3.2]]);
  teeth([-15, 0, Z + 1.3], [-7.4, 0, Z + 1.3], 9.2, 0.55);
  teeth([8.9, 0, Z + 1.3], [17, 0, Z + 1.3], 9.2, 0.55);
  for (const [x, wide, high] of [[-15.6, 7.2, 14.5], [15.2, 7.6, 13.4]] as const) {
    slabs.push([[x, high / 2, Z + 1.6], [wide, high, 8.4]], [[x, high - 0.15, Z + 1.6], [wide + 0.5, 0.3, 8.9]]);
    teeth([x - wide / 2, 0, Z + 5.65], [x + wide / 2, 0, Z + 5.65], high, 0.55);
    for (const s of [-1, 1]) teeth([x + s * (wide / 2 - 0.25), 0, Z - 2], [x + s * (wide / 2 - 0.25), 0, Z + 5.4], high, 0.55);
  }
  const wall = createSolids(stage, {geometry: new three.BoxGeometry(1, 1, 1, 1, 1, 1), count: slabs.length, color: [0.35, 0.31, 0.25], surface: MASONRY});
  slabs.forEach(([at, size, turn], i) => wall.place(i, at, size, turn));
  keep(wall);
  // 塔上的窗洞：黑的，窗顶是圆的
  const holes: V3[] = [[-15.6, 9.6, Z + 5.82], [-13.2, 5.4, Z + 5.82], [15.2, 8.8, Z + 5.82]];
  const arch = new three.Shape().moveTo(-0.38, -0.9).lineTo(0.38, -0.9).lineTo(0.38, 0.5).absarc(0, 0.5, 0.38, 0, Math.PI, false).lineTo(-0.38, -0.9);
  const windows = createSolids(stage, {geometry: new three.ShapeGeometry(arch, 24), count: holes.length, color: [0.006, 0.005, 0.005], roughness: 1});
  holes.forEach((at, i) => windows.place(i, at));
  keep(windows);

  // ---------------------------------------------------------------- 塌下来的碎石，从口子一直铺到院子里
  const stones = createSolids(stage, {geometry: lump(1, 0.3, 2), count: 1400, color: hex('#8d8371'), roughness: 0.95, surface: 'albedo = mix(vec3(.25, .215, .165), vec3(.19, .078, .05), step(.74, vPick.x))*(.55 + .6*vPick.y); { vec4 g = ownNoise(1.6); albedo *= .72 + .55*g.g; n = ownBump(n, 1.6, .02); }'});
  for (let i = 0; i < 1400; i += 1) {
    const u = random() ** 0.8, spread = mix(1.6, 7.5, u), x = 1 + (random() + random() - 1) * spread * 1.25, z = Z + 1 + u * 8.2, heap = 1.95 * (1 - u) ** 1.5 * Math.exp(-(((x - 1) / 3) ** 2)), s = mix(0.4, 0.05, u ** 0.5) * (0.4 + random() ** 2);
    stones.place(i, [x, Math.max(0, heap * (0.7 + 0.3 * random())) + s * 0.25, z], [s * (0.8 + 0.6 * random()), s * 0.75, s], [random() * 6, random() * 6, random() * 6]);
  }
  keep(stones);
  const heap = createSolids(stage, {geometry: new three.SphereGeometry(1, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2), color: hex('#5c4d3a'), roughness: 1, surface: 'vec4 g = noiseOn(vWorld*.5, n), h = noiseOn(vWorld*3., n); albedo *= .5 + .5*g.g + .3*h.b; n = bumped(bumped(n, vWorld*.5, .06), vWorld*3., .02);'});
  heap.place(0, [1, -0.1, Z + 0.6], [3.7, 1.35, 4.2]);
  keep(heap);

  // ---------------------------------------------------------------- 院子的石板地。石弹砸的地方裂开、陷下去
  const uSince = {value: -1};
  const floor = createSolids(stage, {
    geometry: new three.PlaneGeometry(120, 90, 1, 1).rotateX(-Math.PI / 2).translate(0, 0, 10), color: hex('#7d7362'), roughness: 0.92, uniforms: {uSince},
    declare: 'uniform float uSince;',
    surface: /* glsl */ `{
      vec2 p = vWorld.xz, q = mat2(.94, .34, -.34, .94)*p; float foot = max(length(dFdx(vWorld)), length(dFdy(vWorld)));
      float row = floor(q.y/.62), cx = q.x/.95 + .37*row + .21*sin(row*5.); vec2 f = vec2(fract(cx), fract(q.y/.62)), edge = (.5 - abs(f - .5))*vec2(.95, .62); vec3 luck = dice(vec3(floor(cx), row, 6.));
      vec4 big = noiseOn(vWorld*.07, vec3(0., 1., 0.)), mid = noiseOn(vWorld*.6, vec3(0., 1., 0.)), fine = noiseOn(vWorld*4., vec3(0., 1., 0.));
      float gap = 1. - smoothstep(.012 + .012*mid.g, .03 + foot, min(edge.x, edge.y));
      albedo = mix(vec3(.135, .115, .09), vec3(.235, .205, .165), luck.x*.55 + mid.g*.45)*(.74 + .45*big.r)*(.82 + .34*fine.b);
      albedo = mix(albedo, mix(vec3(.10, .08, .055), vec3(.09, .10, .04), step(.6, luck.y)), gap*.85);
      float dirt = smoothstep(.5, .72, big.g*.5 + mid.a*.5); albedo = mix(albedo, vec3(.17, .14, .102)*(.7 + .5*fine.g), dirt*.75);
      // 砸裂：从落点往外一道道，近处密，再绕着落点两圈
      float r = length(p), a = atan(p.y, p.x), hit = step(0., uSince), reach = 2.3*clamp(uSince*14., 0., 1.);
      float w = a*13./6.2832 + 1.1*mid.r + .5*sin(r*5.) + .35*fine.r, ray = abs(fract(w) - .5)*6.2832/13.*r; vec3 own = dice(vec3(floor(w + .5), 1., 8.));
      float line = 1. - smoothstep(.006, .02 + foot + .02*(1. - r/2.3), ray); line *= step(r, reach*(.45 + .55*own.x));
      float ring = 1. - smoothstep(.006, .02 + foot, abs(r - .62 - .1*sin(a*5.) - .12*mid.g)); ring = max(ring, .8*(1. - smoothstep(.005, .018 + foot, abs(r - 1.08 - .13*sin(a*4. + 1.) - .15*mid.r))));
      float crack = hit*max(line, ring*step(r, reach)); albedo *= 1. - .85*crack;
      albedo = mix(albedo, vec3(.34, .305, .25)*(.8 + .3*fine.g), hit*.6*smoothstep(1.35, .3, r + .4*(mid.g - .5)));      // 砸出来的石粉
      vec4 sand = noiseOn(vWorld*7.3 + .4*mid.xyz, vec3(0., 1., 0.)); float close = fadeDetail(vWorld*7.3);
      albedo *= 1. + close*(.7*(sand.b - .5) + .5*(sand.g - .5)); albedo = mix(albedo, vec3(.33, .29, .23), .7*close*smoothstep(.7, .8, sand.r));   // 细砂和小石子
      n = bumped(bumped(bumped(n, vWorld*.6, .016), vWorld*4., .0035), vWorld*9., .0016);
      vec2 tip = (luck.yz - .5)*.05; n = normalize(n + vec3(tip.x, 0., tip.y));
    }`,
  });
  keep(floor);

  // 落点四周的石板：一块块翘起来
  const shape = new three.Shape(([[-0.5, -0.4], [0.35, -0.5], [0.5, 0.15], [0.1, 0.5], [-0.42, 0.36]] as const).map(([x, y]) => new three.Vector2(x, y)));
  const plates = createSolids(stage, {geometry: new three.ExtrudeGeometry(shape, {depth: 0.16, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.015, bevelSegments: 2}).rotateX(-Math.PI / 2), count: 15, color: [0.2, 0.175, 0.14], roughness: 0.95, surface: '{ vec4 g = ownNoise(1.1), h = ownNoise(6.); albedo *= (.7 + .4*vPick.x)*(.7 + .4*g.g + .25*h.b); n = ownBump(ownBump(n, 1.1, .012), 6., .003); }'});
  const RING = Array.from({length: 15}, (_, i) => ({a: (i / 15) * 6.283 + 0.25 * random(), far: (i % 3 === 1 ? 0.88 : 0.52) + 0.1 * random(), big: 0.34 + 0.24 * random(), tilt: 0.24 + 0.4 * random(), turn: random() * 6}));
  solids.push(plates);

  // ---------------------------------------------------------------- 石弹：凿圆的花岗岩，一道道凿痕
  const grey = /* glsl */ `{ vec4 g = ownNoise(.8), h = ownNoise(3.6), s = ownNoise(17.); vec3 c = mix(vec3(.06, .057, .054), vec3(.135, .128, .118), g.g*.5 + h.b*.5);
    c = mix(c, vec3(.05), .75*smoothstep(.62, .7, s.b)); c = mix(c, vec3(.55, .52, .48), .22*smoothstep(.63, .72, s.g)); albedo = c*(.8 + .4*g.r); albedo = mix(albedo, vec3(.27, .22, .16), .5*smoothstep(.1, -.8, vOwn.y*3.));
    rough = .88; n = ownBump(n, .8, .02); }`;
  const ball = createSolids(stage, {geometry: lump(24, 0.0055, 5), count: 1, color: [0.3, 0.29, 0.27], surface: grey});
  solids.push(ball);
  const spent = keep(createSolids(stage, {geometry: lump(12, 0.009, 9), count: 3, color: [0.3, 0.29, 0.27], surface: grey}));
  ([[-3.4, 0.24, -4.6, 0.42], [4.6, 0.2, -6.2, 0.42], [6.6, 0.3, -2.3, 0.42]] as const).forEach(([x, y, z, r], i) => spent.place(i, [x, y, z], [r, r, r], [i, i * 2, i]));
  spent.commit();

  // ---------------------------------------------------------------- 崩出去的碎石：抛出去、弹一下、停住
  const CHIPS = 260, chips = createSolids(stage, {geometry: lump(1, 0.24, 7), count: CHIPS, color: [0.34, 0.3, 0.245], roughness: 0.95, surface: 'albedo *= .55 + .7*vPick.x;'});
  const THROWN = Array.from({length: CHIPS}, () => { const a = random() * 6.283, hard = random() ** 1.6; return {way: [Math.cos(a), Math.sin(a)] as const, from: 0.35 + 0.3 * random(), out: 0.8 + 5.2 * hard, up: 1.6 + 4.6 * random() * (0.35 + hard), size: 0.012 + 0.055 * random() ** 3, spin: random() * 12}; });
  solids.push(chips);

  // 塔顶一面破旗
  const FLAG = {at: [-13.4, 18.4, Z + 3.4] as V3, wide: 3.4, tall: 1.9};
  const uFlag = {value: 0}, cloth = new three.PlaneGeometry(FLAG.wide, FLAG.tall, 40, 16).translate(FLAG.wide / 2, 0, 0), still = (cloth.getAttribute('position') as THREE.BufferAttribute).clone();
  const flag = createSolids(stage, {geometry: cloth, thin: true, color: hex('#7a1512'), roughness: 0.95, through: [0.3, 0.03, 0.02], uniforms: {uFlag}, surface: `{ vec4 g = ownNoise(1.5); float end = vLocal.x/${FLAG.wide.toFixed(1)}; if (end > .86 + .12*sin(vLocal.y*9.) + .1*(g.g - .5) || length(vec2(vLocal.x - 2.1, vLocal.y*1.4 + .2)) < .22 + .1*g.b) discard; albedo *= .7 + .5*g.b; }`});
  flag.place(0, FLAG.at, [1, 1, 1], [0, -0.35, 0]);
  keep(flag);
  const pole = keep(createSolids(stage, {geometry: new three.CylinderGeometry(0.05, 0.07, 5, 10), color: hex('#3a2c20'), roughness: 0.8}));
  pole.place(0, [FLAG.at[0], 17, FLAG.at[2]]);
  pole.commit();

  return {
    solids, meshes: solids.map(one => one.mesh),
    update(s: number, t: number, up: number, rock: number) {
      uSince.value = s;
      const down = 0.09 * ease(0, 0.05, s);
      ball.place(0, [0, BALL + up - down, 0], [BALL, BALL, BALL], [0.4 + rock * 2 - Math.min(0, s) * 3, 0.3, rock]);
      RING.forEach(({a, far, big, tilt, turn}, i) => {
        const lift = s < 0 ? 0 : clamp01((s - far * 0.03) / 0.07), shake = lift * 0.16 * Math.exp(-Math.max(0, s) * 5) * Math.sin(s * 34 + i), lean = tilt * lift * (1 + shake);
        plates.place(i, [Math.cos(a) * far, s < 0 ? -0.4 : -0.15 + lift * (0.05 + 0.5 * big * Math.sin(lean)), Math.sin(a) * far], [big, 1, big], [Math.sin(a) * lean, 0, -Math.cos(a) * lean].map((v, k) => k === 1 ? turn : v) as V3);
      });
      THROWN.forEach(({way, from, out, up: fast, size, spin}, i) => {
        const air = (2 * fast) / 9.8, run = Math.max(0, s), hop = 0.32, k = Math.min(run, air), again = clamp01((run - air) / (air * hop)), x = from + out * k * 0.9 + out * 0.32 * air * hop * again;
        const y = run < air ? fast * k - 4.9 * k * k : 4.9 * (air * hop) ** 2 * 0.25 * 4 * again * (1 - again);
        chips.place(i, [way[0] * x, y + size * 0.4, way[1] * x], s < 0 ? [0, 0, 0] : [size, size * 0.7, size * 0.9], [spin + (k + again * 0.2) * 9, spin, (k + again * 0.2) * 7]);
      });
      const spots = cloth.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < spots.count; i += 1) { const [x, y] = [still.getX(i), still.getY(i)], u = x / FLAG.wide; spots.setXYZ(i, x * 0.94, y - 0.5 * u * u + 0.07 * u * Math.sin(x * 2.6 - t * 6 + 1), u * (0.34 * Math.sin(x * 2.3 - t * 6.5) + 0.12 * Math.sin(x * 5.1 + y * 2 - t * 9))); }
      spots.needsUpdate = true;
      cloth.computeVertexNormals();
      for (const one of [ball, plates, chips]) one.commit();
    },
    dispose() { for (const one of solids) one.dispose(); },
  };
}
