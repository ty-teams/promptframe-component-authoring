/**
 * 一座青砖城门：拱洞、包铁钉的大木门、门闩、石板路。一个单位一米，墙面在 z = 0，门洞往 -z 走，门朝 +z 倒。
 *
 *   const gate = createGate(stage);        objects: gate.meshes      gate.solids 交给 createShadow
 *   gate.lean(a);                          门往前倒了多少弧度，0 立着，Math.PI / 2 平躺在地上
 *   gate.bar(s);                           门闩断了几秒，负的是还好好的
 *   gate.shake(t, hits);                   hits 是被撞的那几下在第几秒，每一下拱顶都往下掉灰渣
 */
import {hex, seededRandom, type V3} from '../../../stage/maths';
import {createSolids, type Solids} from '../../../stage/solids';
import {brick, wood} from '../../../stage/surfaces';
import type {Stage} from '../../../stage/types';

/** 门洞半宽、直着的那段多高、门轴在哪 */
export const [HALF, STRAIGHT, HINGE] = [2.3, 3.9, 0.12];
/** 门一共多高 */
export const TALL = STRAIGHT + HALF;
const THICK = 0.16;
/** 门上离门轴 r 远、离正中 x 远、高出门面 h 的一点，门倒了 a 以后在哪 */
export const onGate = (a: number, x: number, r: number, h = 0): V3 => [x, r * Math.cos(a) - h * Math.sin(a), HINGE + r * Math.sin(a) + h * Math.cos(a)];

export function createGate(stage: Stage) {
  const {three} = stage, random = seededRandom(stage.seed + 77), solids: Solids[] = [];
  const keep = (one: Solids) => { solids.push(one); return one; };
  const arched = (half: number, top: number) => new three.Shape().moveTo(-half, 0).lineTo(half, 0).lineTo(half, top).absarc(0, top, half, 0, Math.PI, false).lineTo(-half, 0);

  // ---------------------------------------------------------------- 墙
  const face = new three.Shape().moveTo(-26, 0).lineTo(-HALF, 0).lineTo(-HALF, STRAIGHT).absarc(0, STRAIGHT, HALF, Math.PI, 0, true).lineTo(HALF, 0).lineTo(26, 0).lineTo(26, 13).lineTo(-26, 13).lineTo(-26, 0);
  const grey = brick({color: hex('#5f6163'), scale: 0.85});
  keep(createSolids(stage, {geometry: new three.ExtrudeGeometry(face, {depth: 3.4, bevelEnabled: false, curveSegments: 48}).translate(0, 0, -3.4), ...grey, surface: `${grey.surface} { vec4 big = noiseOn(vWorld*.09, n), wash = noiseOn(vec3(vWorld.x, vWorld.y*.05, vWorld.z)*.7, n); albedo *= .62 + .6*big.g; albedo *= 1. - .4*smoothstep(.5, .78, wash.r)*smoothstep(1., 6., vWorld.y); albedo = mix(albedo, vec3(.075, .085, .05), .5*smoothstep(1.3, .1, vWorld.y + 1.2*(big.a - .5))); }`})).place(0, [0, 0, 0]);
  // 拱圈：两道竖砌的砖，凸出来一点
  const WEDGES = 46, wedges = keep(createSolids(stage, {geometry: new three.BoxGeometry(1, 1, 1), count: WEDGES * 2, color: hex('#7d7a72'), roughness: 0.9, surface: 'albedo *= .6 + .6*vPick.x; { vec4 g = ownNoise(3.); albedo *= .75 + .45*g.b; n = ownBump(n, 3., .012); }'}));
  for (let i = 0; i < WEDGES; i += 1) for (const k of [0, 1]) { const a = ((i + 0.5) / WEDGES) * Math.PI, r = HALF + 0.17 + k * 0.33; wedges.place(i * 2 + k, [Math.cos(a) * r, STRAIGHT + Math.sin(a) * r, 0.01], [0.3, (Math.PI * r) / WEDGES - 0.014, 0.16 - k * 0.05], [0, 0, a]); }
  // 墙脚一溜条石
  const plinth = keep(createSolids(stage, {geometry: new three.BoxGeometry(1, 1, 1), count: 40, color: hex('#8c8678'), roughness: 0.9, surface: 'albedo *= .65 + .5*vPick.x; { vec4 g = noiseOn(vWorld*1.3, n), h = noiseOn(vWorld*6., n); albedo *= .7 + .4*g.g + .25*(h.b - .5); n = bumped(bumped(n, vWorld*1.3, .03), vWorld*6., .006); }'}));
  for (let i = 0; i < 40; i += 1) { const side = i % 2 ? 1 : -1, k = Math.floor(i / 2); plinth.place(i, [side * (HALF + 0.62 + k * 1.2), 0.24, 0.02], [1.18, 0.5 + 0.03 * random(), 0.22]); }

  // ---------------------------------------------------------------- 地：石板路，车辙，门外的野地和远山
  keep(createSolids(stage, {
    geometry: new three.PlaneGeometry(160, 260).rotateX(-Math.PI / 2).translate(0, 0, -90), color: hex('#7a7468'), roughness: 0.85,
    surface: /* glsl */ `{
      vec2 p = vWorld.xz; float row = floor(p.y/.7), cx = p.x/1.15 + .5*mod(row, 2.) + .2*sin(row*3.); vec2 f = vec2(fract(cx), fract(p.y/.7)), e = (.5 - abs(f - .5))*vec2(1.15, .7); vec3 luck = dice(vec3(floor(cx), row, 2.));
      vec4 big = noiseOn(vWorld*.09, vec3(0., 1., 0.)), mid = noiseOn(vWorld*.7, vec3(0., 1., 0.)), fine = noiseOn(vWorld*5., vec3(0., 1., 0.)); float foot = max(length(dFdx(vWorld)), length(dFdy(vWorld)));
      float gap = 1. - smoothstep(.012, .03 + foot, min(e.x, e.y)), wild = smoothstep(-4., -9., p.y + 2.*(big.g - .5)); vec3 c = mix(vec3(.12, .112, .097), vec3(.225, .21, .18), luck.x*.6 + mid.g*.4)*(.7 + .5*big.r)*(.8 + .36*fine.b);
      c = mix(c, vec3(.05, .045, .032), .85*gap); c *= 1. - .28*smoothstep(.2, .06, abs(abs(p.x) - .82));
      albedo = mix(c, mix(vec3(.13, .12, .055), vec3(.23, .18, .10), mid.r)*(.7 + .5*fine.g), wild);
      n = bumped(bumped(n, vWorld*.7, .014), vWorld*5., .003); vec2 tip = (luck.yz - .5)*.045*(1. - wild); n = normalize(n + vec3(tip.x, 0., tip.y)); rough = .9 - .25*mid.a*(1. - wild);
    }`,
  })).place(0, [0, 0, 0]);
  const hills = keep(createSolids(stage, {geometry: new three.SphereGeometry(1, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2), count: 7, color: hex('#38452f'), roughness: 1, surface: '{ vec4 g = noiseOn(vWorld*.05, n), h = noiseOn(vWorld*.4, n); albedo *= .5 + .6*g.g + .4*(h.b - .5); n = bumped(n, vWorld*.05, 1.6); }'}));
  for (let i = 0; i < 7; i += 1) hills.place(i, [-70 + i * 24 + 9 * Math.sin(i * 4), -1, -150 - 16 * Math.sin(i * 2.3)], [34 + 9 * Math.sin(i), 9 + 6 * Math.sin(i * 1.7 + 1), 26]);

  // ---------------------------------------------------------------- 门：两扇木板，三道铁箍，一排排铁钉
  const plank = wood({color: hex('#5e2a1c'), along: 'y', scale: 1.4});
  const door = keep(createSolids(stage, {geometry: new three.ExtrudeGeometry(arched(HALF - 0.07, STRAIGHT - 0.03), {depth: THICK, bevelEnabled: false, curveSegments: 40}), ...plank, surface: `
    if (abs(vLocal.x) < .014) discard;
    ${plank.surface} { float at = abs(vLocal.x)/.38, f = fract(at); vec3 own = dice(vec3(floor(at)*sign(vLocal.x), 3., 1.)); float foot = fwidth(at); vec4 g = ownNoise(.9), h = ownNoise(5.);
      albedo *= .6 + .7*own.x; albedo = mix(albedo, vec3(.10, .075, .055)*(.6 + .8*h.b), .75*smoothstep(.5, .66, g.g*.6 + h.r*.4));            // 漆掉了，露出旧木头
      albedo *= 1. - .85*(1. - smoothstep(.02, .045 + foot, min(f, 1. - f))); albedo *= mix(.55, 1., smoothstep(0., .9, vLocal.y)); rough = .78; }`}));
  const iron = 'albedo *= .6 + .6*vPick.x; { vec4 g = ownNoise(5.); albedo = mix(albedo, vec3(.11, .05, .025), .55*smoothstep(.5, .7, g.g)); rough += .25*(g.b - .5); n = ownBump(n, 5., .01); }';
  const BANDS = [0.55, 2.0, 3.45], bands = keep(createSolids(stage, {geometry: new three.BoxGeometry(HALF - 0.12, 0.2, 0.03), count: BANDS.length * 2, color: hex('#37332f'), metal: 0.7, roughness: 0.6, surface: iron}));
  const STUDS: [number, number][] = [];
  for (let row = 0; row < 11; row += 1) for (let k = 0; k < 10; k += 1) { const x = (k - 4.5) * 0.44, y = 0.28 + row * 0.55; if (Math.abs(x) < HALF - 0.2 && (y < STRAIGHT || Math.hypot(x, y - STRAIGHT) < HALF - 0.22)) STUDS.push([x, y]); }
  const studs = keep(createSolids(stage, {geometry: new three.SphereGeometry(0.075, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2), count: STUDS.length, color: hex('#4a443c'), metal: 0.8, roughness: 0.45, surface: iron}));
  const beam = wood({color: hex('#6e4a2c'), scale: 1.2}), bar = keep(createSolids(stage, {geometry: new three.BoxGeometry(2.05, 0.26, 0.22, 12, 1, 1).translate(1.02, 0, 0), count: 2, ...beam}));

  // 拱顶掉下来的灰渣
  const GRIT = 260, grit = keep(createSolids(stage, {geometry: new three.IcosahedronGeometry(1, 0), count: GRIT, color: hex('#8e887a'), roughness: 1, surface: 'albedo *= .5 + .8*vPick.x;'}));
  const FALLS = Array.from({length: GRIT}, () => { const a = random() * Math.PI; return {x: Math.cos(a) * (HALF + 0.3 * random()), y: STRAIGHT + Math.sin(a) * HALF, z: 0.05 + 0.5 * random(), late: 0.16 * random(), size: 0.012 + 0.045 * random() ** 3, spin: random() * 9}; });
  for (const one of solids) one.commit();

  return {
    solids, meshes: solids.map(one => one.mesh),
    lean(a: number) {
      door.place(0, onGate(a, 0, 0, -THICK), [1, 1, 1], [a, 0, 0]);
      BANDS.forEach((y, i) => { for (const s of [0, 1]) bands.place(i * 2 + s, onGate(a, (s ? 1 : -1) * HALF * 0.49, y, 0.012), [1, 1, 1], [a, 0, 0]); });
      STUDS.forEach(([x, y], i) => studs.place(i, onGate(a, x, y), [1, 1, 1], [a, 0, 0]));
      for (const one of [door, bands, studs]) one.commit();
    },
    /** s 小于 0 时闩着，断了以后两截各自翻着飞出来 */
    bar(s: number, a = 0) {
      for (const k of [0, 1]) {
        const side = k ? 1 : -1, u = Math.max(0, s), [x, y, z] = onGate(a, 0, 1.32, 0.13);
        bar.place(k, u ? [x + side * 1.1 * u, Math.max(0.14, y + 1.5 * u - 4.9 * u * u), z + 2.6 * u] : [x, y, z], [1, 1, 1], [a + u * 3 * side, k ? 0 : Math.PI, u * (k ? -2.4 : 2.1)]);
      }
      bar.commit();
    },
    shake(t: number, hits: number[]) {
      const last = hits.reduce((best, at) => at <= t ? at : best, -9);
      FALLS.forEach(({x, y, z, late, size, spin}, i) => { const s = t - last - late, high = y - 4.9 * s * s; grit.place(i, [x + 0.1 * Math.sin(spin) * s, Math.max(0.01, high), z + 0.25 * s], s > 0 && last > -9 ? [size, size, size] : [0, 0, 0], [spin * (1 + s), spin, 0]); });
      grit.commit();
    },
    dispose() { for (const one of solids) one.dispose(); },
  };
}
