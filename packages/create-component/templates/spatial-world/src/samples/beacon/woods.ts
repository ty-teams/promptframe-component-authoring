/**
 * 光最先穿过的一段：黄昏的桦树林，尽头一道海堤，中间开着门洞。只有一两秒，飞快，所以力气花在离光近的那几排上：树皮、落叶、石头缝，都被两条光照得一亮。
 *
 *   const woods = createWoods(stage, beams.lit, eyes);     // eyes 是镜头走过的点，挡在路上的树不种
 *   woods.update(clock);                                   // clock 是那个世界走到第几秒，落叶照它飘
 */
import {hex, mix, seededRandom, type V3} from '../../stage/maths';
import {createSolids, type Solids} from '../../stage/solids';
import {createTrees} from '../../stage/trees';
import type {Stage} from '../../stage/types';
import {block} from '../transitions/puddle/lane';
import {BEAMS_GLSL, middle, type createBeams} from './beams';

type Lit = ReturnType<typeof createBeams>['lit'];
/** 林子的地有多高；海堤从哪到哪（离灯口多少米）；门洞正中、半宽、门槛、起拱多高 */
export const GROUND = 0.9, WALL = {from: 150, to: 155}, GATE = {x: 1.33, half: 3.2, sill: 3.1, spring: 5.5};
const zOf = (s: number) => 2000 - s;

export function createWoods(stage: Stage, lit: Lit, eyes: V3[]) {
  const {three} = stage, random = seededRandom(stage.seed + 71), shine = {uniforms: lit, declare: BEAMS_GLSL};
  // ---- 种树：光走的那条道空出来，两边越近越密。镜头要过的地方也不种
  const trees: {at: V3; tall: number; thick: number; turn: number; lean: [number, number]}[] = [];
  for (let k = 0; k < 4000 && trees.length < 270; k += 1) {
    const s = 4.5 + random() * 140, side = random() < 0.5 ? -1 : 1, x = middle(s)[0] + side * (1.7 + s * 0.009 + 26 * random() ** 2.3), z = zOf(s);
    if (trees.some(one => Math.hypot(one.at[0] - x, one.at[2] - z) < 1.3) || eyes.some(eye => Math.hypot(eye[0] - x, eye[2] - z) < 0.62)) continue;
    trees.push({at: [x, GROUND - 0.1, z], tall: 13 + 6 * random(), thick: 0.1 + 0.085 * random(), turn: random() * 6.28, lean: [(random() - 0.5) * 0.09, (random() - 0.5) * 0.09]});
  }
  const near = trees.filter(({at}) => Math.abs(at[0] - middle(zOf(at[2]))[0]) < 7), far = trees.filter(one => !near.includes(one));
  /** 桦树皮：白，横着一道道皮孔；老枝掉了留下黑眼睛；根上裂成黑的 */
  const bark = /* glsl */ `{
    float h = vLocal.y*vSize.y, a = atan(vLocal.z, vLocal.x)/6.2832 + vPick.x*7., keep = smoothstep(26., 8., distance(cameraPosition, vWorld));
    vec4 fine = texture2D(uNoise, vec2(a*1.0, h*1.9 + vPick.y*9.)), wide = texture2D(uNoise, vec2(a*2., h*.42 + vPick.z*5.)), eye_ = texture2D(uNoise, vec2(a*3., h*.75 + vPick.y*3.));
    float line = smoothstep(.6, .72, fine.g)*smoothstep(.35, .6, wide.b), scar = smoothstep(.66, .74, eye_.r), root = smoothstep(2.4, .3, h + 1.6*(wide.r - .5));
    albedo *= .72 + .4*wide.g + .25*(fine.b - .5); albedo = mix(albedo, albedo*vec3(1.12, .92, .74), smoothstep(.4, .7, wide.r)*.7);
    albedo = mix(albedo, vec3(.035, .03, .026), clamp(line*.85 + scar + root*smoothstep(.35, .62, eye_.g), 0., 1.));
    rough = mix(.62, .9, clamp(line + scar + root, 0., 1.)); n = ownBump(n, 1.4, .012*keep + .001);
    glow += albedo*beams(vWorld, n);
  }`;
  const trunkOf = (list: typeof trees, sides: number, rows: number) => {
    const geometry = new three.CylinderGeometry(0.4, 1, 1, sides, rows, true).translate(0, 0.5, 0), p = geometry.getAttribute('position');
    for (let i = 0; i < p.count; i += 1) { const y = p.getY(i), a = Math.atan2(p.getZ(i), p.getX(i)), flare = 1 + (0.55 + 0.22 * Math.cos(a * 5)) * Math.exp(-y * 46); p.setXYZ(i, p.getX(i) * flare, y, p.getZ(i) * flare); }
    geometry.computeVertexNormals();
    const solid = createSolids(stage, {geometry, count: list.length, color: hex('#cfc8b8'), roughness: 0.7, ...shine, surface: bark, warp: `void warp(inout vec3 p, inout vec3 n){ vec3 k = fract(sin(instanceMatrix[3].xzx*vec3(12.99, 78.23, 37.7))*437.58) - .5; float y = p.y; p.xz += (k.xy*sin(y*4.2 + k.z*9.) + k.yz*.6*sin(y*9. + k.x*7.))*1.5*y; }`, pick: () => [random(), random(), random(), random()]});
    list.forEach(({at, tall, thick, turn, lean}, i) => solid.place(i, at, [thick, tall, thick], [lean[0], turn, lean[1]]));
    solid.commit();
    return solid;
  };
  const trunks = [trunkOf(near, 26, 24), trunkOf(far, 12, 8)];
  // 细枝和叶子用现成的树，干被上面的白桦皮包在里头
  const crowns = createTrees(stage, {trees: trees.map(({at, tall, turn}) => ({at: [at[0], at[2]], tall: tall * 1.02, turn})), ground: () => GROUND - 0.1, center: [1, GROUND, zOf(70)], reach: 90, near: 8, spread: 0.32, leaf: 0.85, size: 0.07, color: hex('#b98a24'), young: hex('#d9b544'), bark: hex('#8d8478'), wind: {way: [0.3, 1], calm: 0.5}});

  // ---- 地：落叶铺满，道上被踩实了一点
  const land = new three.PlaneGeometry(90, 152, 120, 200).rotateX(-Math.PI / 2).translate(1, 0, zOf(74)), q = land.getAttribute('position'), wave = (x: number, z: number) => Math.sin(x * 0.31 + z * 0.11) * 0.5 + Math.sin(x * 0.13 - z * 0.23 + 2) * 0.5;
  for (let i = 0; i < q.count; i += 1) { const [x, z] = [q.getX(i), q.getZ(i)], away = Math.max(0, Math.abs(x - middle(zOf(z))[0]) - 2); q.setY(i, GROUND + 0.05 * wave(x * 5, z * 5) + 0.9 * (1 - Math.exp(-away * 0.09)) * (0.3 + wave(x, z))); }
  land.computeVertexNormals();
  const ground = createSolids(stage, {geometry: land, color: hex('#553a1c'), roughness: 0.85, ...shine, surface: /* glsl */ `{
    vec3 best = vec3(0.), leaf = vec3(0.); float edge = 0.;
    for (int k = 0; k < 2; k++) {                                                              // 两层落叶：每格一片，歪着，尖头
      vec2 g = mat2(.83, .56, -.56, .83)*vWorld.xz*(k == 0 ? 8. : 12.) + float(k)*3.7 + noiseOn(vWorld*.9, n).rg*2.4, cell = floor(g); vec3 d = dice(cell + float(k)*19.); vec2 f = (fract(g) - .5 - (d.xy - .5)*.5)*(1. + .7*d.y); float a = d.z*6.28; f = mat2(cos(a), sin(a), -sin(a), cos(a))*f;
      float in_ = smoothstep(.02, -.02, abs(f.y) - .24*(1. - pow(abs(f.x)*2.3, 2.))); if (in_ > .5) { leaf = mix(vec3(.62, .36, .07), vec3(.3, .13, .035), d.x)*(.6 + .8*d.y); edge = 1. - .5*smoothstep(.02, .0, abs(f.y)); }
    }
    vec4 g = noiseOn(vWorld*.23, n); float shown = fadeDetail(vWorld.xz*11.);
    albedo = mix(albedo*vec3(.7, .6, .5)*(.4 + .9*g.r), leaf, edge*shown*step(.3, g.g + .3)); albedo *= .55 + .8*g.b;
    n = bumped(n, vWorld*1.3, .06); glow += albedo*beams(vWorld, n);
  }`});
  ground.commit();
  // ---- 半空里的落叶：离光近的亮成一片片金
  const flying = Array.from({length: 900}, () => { const s = 4 + random() * 142, m = middle(s); return {x: m[0] + (random() - 0.5) * 7, y: random() * 7, z: zOf(s), fall: 0.5 + 0.5 * random(), a: random() * 6.28, b: random() * 6.28, size: 0.035 + 0.03 * random()}; });
  const blade = new three.PlaneGeometry(1, 2, 4, 6), bp = blade.getAttribute('position');
  for (let i = 0; i < bp.count; i += 1) { const v = bp.getY(i); bp.setXYZ(i, bp.getX(i) * Math.max(0.03, Math.cos((v * Math.PI) / 2) ** 0.7), v, 0.25 * bp.getX(i) ** 2 + 0.12 * v * v); }
  blade.computeVertexNormals();
  const leaves = createSolids(stage, {geometry: blade, count: flying.length, thin: true, through: [0.5, 0.3, 0.06], color: hex('#d8a02c'), roughness: 0.6, ...shine, pick: () => [random(), random(), 0, 0], surface: 'albedo *= mix(vec3(1.), vec3(.9, .5, .3), vPick.x)*(.8 + .4*vPick.y)*(1. - .35*smoothstep(.06, .0, abs(vLocal.x))); glow += albedo*beams(vWorld, n)*1.6;'});

  // ---- 海堤：一层层大石头，门洞上一圈拱石
  const {x, half, sill, spring} = GATE, thick = WALL.to - WALL.from, top = 11.6, shape = new three.Shape().moveTo(-42, -2).lineTo(46, -2).lineTo(46, top).lineTo(-42, top).lineTo(-42, -2);
  const hole = new three.Path().moveTo(x - half, sill).lineTo(x - half, spring).absarc(x, spring, half, Math.PI, 0, true).lineTo(x + half, sill).lineTo(x - half, sill);
  shape.holes.push(hole);
  const stones = /* glsl */ `{
    vec2 at = abs(n.z) > .5 ? vWorld.xy : abs(n.x) > .5 ? vWorld.zy : vec2(vWorld.z, vWorld.x + 40.); float row = floor(at.y/.46), shift = .43*mod(row, 2.) + .3*sin(row*3.1); vec2 q = vec2((at.x + shift)/(.9 + .25*sin(row*1.7)), at.y/.46), f = fract(q), e = min(f, 1. - f)*vec2(1., .46); vec3 d = dice(floor(q));
    float gap = smoothstep(.028, .008, min(e.x, e.y)); vec4 g = noiseOn(vWorld*.6, n), m = noiseOn(vWorld*.12, n);
    albedo *= (.6 + .7*d.x)*(.6 + .7*g.r)*(1. - .7*gap); albedo = mix(albedo, albedo*vec3(.7, .9, .6), smoothstep(.45, .7, m.g)*.7);
    n = bumped(normalize(n + (d - .5)*.16*step(.5, 1. - gap)), vWorld*.7, .16); rough = .85; glow += albedo*beams(vWorld, n);
  }`;
  const wall = createSolids(stage, {geometry: new three.ExtrudeGeometry(shape, {depth: thick, bevelEnabled: false, curveSegments: 40}).translate(0, 0, zOf(WALL.to)), color: hex('#7d776c'), roughness: 0.85, ...shine, surface: stones});
  wall.commit();
  const ring = createSolids(stage, {geometry: block(three, [1, 1, 1], 0.05), count: 46, color: hex('#968e80'), roughness: 0.8, ...shine, pick: () => [random(), random(), random(), 0], surface: '{ vec4 g = noiseOn(vWorld*.7 + vPick.xyz*4., n); albedo *= (.65 + .5*vPick.x)*(.6 + .7*g.r); n = bumped(n, vWorld*.8, .14); glow += albedo*beams(vWorld, n); }'});
  for (let k = 0; k < 46; k += 1) { const i = k % 23, a = Math.PI * ((i + 0.5) / 23), r = half + 0.28; ring.place(k, [x + Math.cos(a) * r, spring + Math.sin(a) * r, k < 23 ? zOf(WALL.from) + 0.02 : zOf(WALL.to) - 0.02], [0.72 * mix(0.94, 1.08, random()), 0.45, 0.5], [0, 0, a]); }
  ring.commit();
  // 从林子上到栈桥的石阶，和堤顶一排垛子
  const steps = createSolids(stage, {geometry: block(three, [1, 1, 1], 0.02), count: 11 + 30, color: hex('#8a8375'), roughness: 0.8, ...shine, pick: () => [random(), random(), random(), 0], surface: '{ vec4 g = noiseOn(vWorld*.8 + vPick.xyz*4., n); albedo *= (.6 + .5*vPick.x)*(.55 + .8*g.r); n = bumped(n, vWorld*.9, .12); glow += albedo*beams(vWorld, n); }'});
  for (let i = 0; i < 11; i += 1) steps.place(i, [x, GROUND + (i + 0.5) * 0.2 - 0.4, zOf(WALL.from) + 0.2 + (10 - i) * 0.36], [half * 2 + 0.6, 0.2 + 0.8, 0.4]);
  for (let i = 0; i < 30; i += 1) steps.place(11 + i, [x - 36 + i * 2.5, top + 0.45, zOf(WALL.from) - 0.5], [1.3, 0.95, 0.9]);
  steps.commit();
  const solids: Solids[] = [...trunks, ground, leaves, wall, ring, steps];
  return {
    solids, casters: [trunks[0]!, wall, ring], objects: [...crowns.meshes, ...solids.map(one => one.mesh)],
    /** 过了海堤，林子就不用画了 */
    update(clock: number, seen: {woods: boolean; wall: boolean}) {
      for (const one of [...trunks, ground, leaves]) one.mesh.visible = seen.woods;
      for (const one of [wall, ring, steps]) one.mesh.visible = seen.wall;
      for (const mesh of crowns.meshes) mesh.visible = seen.woods;
      if (!seen.woods) return;
      flying.forEach(({x: at, y, z, fall, a, b, size}, i) => { const high = (((y - fall * clock) % 7) + 7) % 7; leaves.place(i, [at + 0.3 * Math.sin(clock * 1.7 + a), GROUND + high, z + 0.2 * Math.sin(clock * 1.3 + b)], [size, size, size], [a + clock * 2.1, b + clock * 1.4, a * 2 + clock]); });
      leaves.commit();
    },
    dispose() { crowns.dispose(); for (const one of solids) one.dispose(); },
  };
}
