/**
 * 雨夜的栈桥，时间在这里几乎停住：雨收成一颗颗悬着的水珠，每颗里头都倒映着那两条光；水花停在半空，伞边的水滴连成一串。
 *
 *   const pier = createPier(stage, beams.lit, person);
 *   pier.update(clock, quick, eye);      // clock 是那个世界走到第几秒；quick 是走多快，快的时候水珠收细，运动模糊自己会把它拉成一道道；eye 是镜头在哪，雨跟着它下
 *
 * 只要雨，拿 createRain；只要水花，拿 createSplashes。它们只认 clock，配什么变速都行。
 */
import {clamp01, hex, seededRandom, type V3} from '../../stage/maths';
import {createSolids, type Matter, type Solids} from '../../stage/solids';
import type {Stage} from '../../stage/types';
import {createWorkshop, skins} from '../../stage/workshop';
import {block} from '../transitions/puddle/lane';
import {BEAMS_GLSL, middle, type createBeams} from './beams';

type Lit = ReturnType<typeof createBeams>['lit'];
/** 桥面多高、从哪铺到哪（离灯口多少米）、中线在哪、多宽；人站在哪 */
export const DECK = 3.1, SPAN = {from: 153, to: 206.6}, MIDDLE = 1.75, WIDE = 6.3, HERE = 200;
export const PERSON: V3 = [middle(HERE)[0], DECK, 2000 - HERE];
/** 路灯立在哪几处，两边各一根 */
const POSTS = [161, 172, 183, 194.4, 205.8], SIDE = 2.95, BULB = 3.02;
export const BULBS = POSTS.flatMap(s => [-1, 1].map((k): V3 => [MIDDLE + k * SIDE, DECK + BULB, 2000 - s]));

const UMBRELLA = {radius: 0.54, high: 0.27, long: 0.8};
/** 一把伞：八根伞骨绷着红布，布上挂满水珠，光从底下能把它照透。原点在握着的那一点，伞朝上 */
function createUmbrella(stage: Stage, lit: Lit, color: V3) {
  const {three} = stage, {radius, high, long} = UMBRELLA, STEEP = 1.2, down = (u: number) => -high * (1 - Math.cos(u * STEEP)) / (1 - Math.cos(STEEP)), out = (u: number) => (radius * Math.sin(u * STEEP)) / Math.sin(STEEP);
  const dome = new three.LatheGeometry(Array.from({length: 33}, (_, i) => new three.Vector2(out(i / 32), down(i / 32))), 160), p = dome.getAttribute('position');
  /** 两根骨之间的布往里兜，边上收成八个弯 */
  const dip = (a: number, r: number) => Math.abs(Math.sin(a * 4)) ** 0.8 * r * r;
  for (let i = 0; i < p.count; i += 1) { const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)], k = dip(Math.atan2(z, x), Math.hypot(x, z) / radius); p.setXYZ(i, x * (1 - 0.085 * k), y + long + 0.03 * k, z * (1 - 0.085 * k)); }
  dome.computeVertexNormals();
  const cloth = createSolids(stage, {geometry: dome, count: 1, color, roughness: 0.42, thin: true, through: [0.5, 0.06, 0.035], uniforms: lit, declare: BEAMS_GLSL, surface: /* glsl */ `{
    float a = atan(vLocal.z, vLocal.x), r = length(vLocal.xz)/${radius.toFixed(3)}, seam = smoothstep(.05, .0, abs(sin(a*4.))*r), hem = smoothstep(.955, .975, r/(1. - .085*pow(abs(sin(a*4.)), .8)*r*r));
    vec4 g = ownNoise(9.); albedo *= (.82 + .3*g.b)*(1. - .35*seam)*(1. - .4*hem);
    vec2 q = vec2(a*5.2, r*9.)*vec2(1., 1.), cell = floor(q*2.); vec3 d = dice(cell); vec2 f = (fract(q*2.) - .5 - (d.xy - .5)*.5)*vec2(max(r, .2)*1.0, 1.); float size = .1 + .2*d.z*d.z, bead = step(.35, d.x)*smoothstep(size, size*.55, length(f)), lens = length(f)/size;
    vec3 across = normalize(vec3(-vLocal.z, 0., vLocal.x)), along = normalize(cross(n, across)); n = normalize(n + bead*lens*1.1*(across*f.x + along*f.y)/max(length(f), 1e-3)); rough = mix(rough, .08, bead);
    vec3 view = normalize(cameraPosition - vWorld), back = reflect(-view, n); albedo *= 1. - .25*bead;
    glow += albedo*beams(vWorld, n) + vec3(.62, .07, .04)*beams(vWorld, -n)*.55*(1. - .6*seam) + beamsIn(vWorld, back, mix(.25, .05, bead))*(.05 + .5*bead*pow(1. - max(dot(n, view), 0.), 3.));
  }`});
  const shop = createWorkshop(stage, {size: 0.9}), steel = skins.plain(hex('#2a2c2e'), 0.3), grip = skins.wood(hex('#5a2f16'));
  shop.tube([[0, -0.08, 0], [0, long + 0.02, 0]], 0.006, steel); shop.turned([[0.011, long - 0.005], [0.009, long + 0.02], [0.004, long + 0.06], [0.002, long + 0.075]], steel);
  shop.tube([[0, 0.05, 0], [0, -0.1, 0], [0, -0.15, 0.012], [0, -0.17, 0.04], [0, -0.155, 0.068], [0, -0.13, 0.075]], 0.011, grip, {bend: 0.03}); shop.turned([[0.016, long - 0.25], [0.016, long - 0.215], [0.01, long - 0.2]], steel);
  for (let i = 0; i < 8; i += 1) { const a = (i / 8) * Math.PI * 2, [c, s] = [Math.cos(a), Math.sin(a)], rib = (u: number): V3 => [c * (out(u) - 0.002), long + down(u) - 0.007, s * (out(u) - 0.002)]; shop.tube([0.03, 0.2, 0.4, 0.6, 0.8, 1].map(rib), 0.0022, steel); shop.tube([[c * 0.014, long - 0.23, s * 0.014], rib(0.52)], 0.002, steel); }
  const frame = shop.build({grime: 0.1, dust: 0, uniforms: lit, declare: BEAMS_GLSL, surface: '{ vec3 view = normalize(cameraPosition - vWorld); glow += albedo*beams(vWorld, n) + beamsIn(vWorld, reflect(-view, n), .1)*.35; }'});
  return {
    solids: [cloth, frame],
    /** lean 是往前（-z）斜多少弧度；还回来伞边第 a 弧度那一点在哪 */
    place(hand: V3, lean: number) {
      const [c, s] = [Math.cos(lean), Math.sin(lean)];
      for (const one of [cloth, frame]) { one.place(0, hand, [1, 1, 1], [-lean, 0, 0]); one.commit(); }
      return (a: number): V3 => { const [x, y, z] = [Math.cos(a) * radius, long - high, Math.sin(a) * radius]; return [hand[0] + x, hand[1] + y * c + z * s, hand[2] + z * c - y * s]; };
    },
  };
}

/** 一颗水长什么样：里头的景是倒过来的，边上亮一圈，两条光在里面弯成两道 */
const water = (lit: Lit): Pick<Matter, 'color' | 'roughness' | 'uniforms' | 'declare' | 'surface'> => ({
  color: [0.01, 0.012, 0.014], roughness: 0.07, uniforms: lit, declare: BEAMS_GLSL,
  surface: /* glsl */ `{
    vec3 view = normalize(cameraPosition - vWorld); float face = max(dot(n, view), 0.), rim = .02 + .98*pow(1. - face, 5.);
    vec3 in_ = normalize(-view - n*1.15*face), out_ = reflect(-view, n);
    vec3 sky = mix(uHorizon, uZenith, smoothstep(0., .7, abs(in_.y)))*(in_.y > 0. ? 1. : .22);
    vec3 near = beams(vWorld, normalize(n*.6 - view)) + beams(vWorld, normalize(n*.8 + view))*.6; float edge = pow(1. - face, 2.2), spot = pow(max(dot(n, normalize(view + vec3(0., .9, 0.))), 0.), 40.);
    glow = sky*(.7 + 1.6*edge) + beamsIn(vWorld, in_, .3)*1.6 + beamsIn(vWorld, out_, .08)*(rim*2. + .25) + near*(.12 + .75*edge + 2.*spot) + (uZenith + uHorizon)*2.5*spot;
  }`,
});

/** 雨。只下在 at 四周一方里，挪到哪都接得上，雨点不会跟着镜头走 */
export function createRain(stage: Stage, lit: Lit, many = 15000) {
  const {three} = stage, random = seededRandom(stage.seed + 5), room: V3 = [13, 8, 13];
  const uniforms = {uClock: {value: 0}, uLong: {value: 0}, uAround: {value: new three.Vector3()}, uTall: {value: 1080}}, look = water(lit);
  const drops = createSolids(stage, {
    ...look, geometry: new three.SphereGeometry(1, 12, 10), count: many, detail: 0, uniforms: {...look.uniforms, ...uniforms},
    warp: /* glsl */ `uniform float uClock; uniform float uLong; uniform vec3 uAround; uniform float uTall;
      void warp(inout vec3 p, inout vec3 n){
        vec3 seed = instanceMatrix[3].xyz, room = vec3(${room.map(v => v.toFixed(1)).join(', ')}); float own = fract(seed.x*7.31 + seed.z*3.17), fall = 7.6 + 2.2*own;
        vec3 at = seed; at.y -= uClock*fall; at.x += uClock*.35;
        at = mod(at - uAround + room*.5, room) - room*.5 + uAround;
        // 伞底下没有雨，桥面以下只剩桥外头的
        vec2 off = at.xz - vec2(${PERSON[0].toFixed(3)}, ${PERSON[2].toFixed(3)}); float gone = step(length(off + vec2(.0, .05)), ${(UMBRELLA.radius * 1.02).toFixed(3)})*step(at.y, ${(DECK + 1.98).toFixed(3)});
        gone = max(gone, step(abs(at.x - ${MIDDLE.toFixed(2)}), ${(WIDE / 2).toFixed(2)})*step(at.y, ${DECK.toFixed(2)})*step(${(2000 - SPAN.to).toFixed(1)}, at.z));
        float away = distance(at, cameraPosition), size = .005 + .009*own*own*own, seen = max(size, away*1.05/(uTall*1.4)); size = seen*mix(1., .5, clamp(uLong*1000., 0., 1.))*step(mix(.28, 1.1, clamp(uLong*1000., 0., 1.)), away)*(1. - gone);
        // 悬着的水珠底下平一点、上头圆一点，还在一鼓一鼓
        float wob = .1*sin(uClock*40. + own*60.); vec3 q = p*vec3(1. + wob, .92 - wob, 1. + wob); q.y += .06*(1. - p.y*p.y);
        float half_ = fall*uLong; q.y = q.y*size + sign(p.y)*half_*(.35 + .65*abs(p.y)); q.xz *= size/sqrt(1. + half_/size*.02);
        p = q + at - seed; if (size <= 0.) p = vec3(0., -90., 0.) - seed; n = normalize(vec3(n.x, n.y/(1. + half_/max(size, 1e-4)), n.z));
      }`,
  });
  for (let i = 0; i < many; i += 1) drops.place(i, [random() * room[0], random() * room[1], random() * room[2]]);
  drops.commit();
  return {solid: drops, update(clock: number, quick: number, at: V3, height: number) { uniforms.uClock.value = clock; uniforms.uLong.value = quick * 0.0012; uniforms.uAround.value.set(...at); uniforms.uTall.value = height; }};
}

/** 雨点砸在硬面上溅起来的一圈水花，顶上还飞着几粒 */
export function createSplashes(stage: Stage, lit: Lit, spots: {at: V3; size: number}[]) {
  const {three} = stage, random = seededRandom(stage.seed + 9), AROUND = 84, UP = 7, TEETH = 13, at: number[] = [], index: number[] = [];
  for (let j = 0; j <= UP; j += 1) for (let i = 0; i <= AROUND; i += 1) {
    const a = (i / AROUND) * Math.PI * 2, v = j / UP, tooth = 0.5 + 0.5 * Math.cos(a * TEETH + 0.8 * Math.sin(a * 3)), tall = 0.62 + 0.38 * tooth ** 2, r = 0.72 + 0.34 * v * v + 0.05 * v * tooth;
    at.push(Math.cos(a) * r, v * tall, Math.sin(a) * r);
    if (i && j) { const k = j * (AROUND + 1) + i; index.push(k, k - 1, k - AROUND - 1, k - 1, k - AROUND - 2, k - AROUND - 1); }
  }
  const crown = new three.BufferGeometry();
  crown.setAttribute('position', new three.Float32BufferAttribute(at, 3)); crown.setIndex(index); crown.computeVertexNormals();
  const look = water(lit), crowns = createSolids(stage, {...look, geometry: crown, count: spots.length, thin: true, detail: 0});
  const EACH = 6, beads = createSolids(stage, {...look, geometry: new three.SphereGeometry(1, 12, 10), count: spots.length * EACH, detail: 0});
  const own = spots.map(() => ({late: random(), every: 0.3 + 0.35 * random(), turn: random() * 6.28, dx: random() - 0.5, dz: random() - 0.5}));
  const fly = spots.map(() => Array.from({length: EACH}, () => ({a: random() * 6.28, out: 0.35 + 0.5 * random(), up: 0.9 + 0.7 * random(), r: 0.0014 + 0.0018 * random()})));
  return {
    solids: [crowns, beads],
    update(clock: number, floor: number) {
      spots.forEach(({at: [x, y, z], size}, i) => {
        const {late, every, turn, dx, dz} = own[i]!, n = Math.floor(clock / every + late), age = (clock / every + late - n) * every, live = clamp01(1 - age / 0.11), hop = Math.sin(n * 12.9898 + i * 78.2) * 0.5;
        const spot: V3 = [x + (dx + hop) * 0.3 * floor, y, z + (dz - hop) * 0.3 * floor], r = size * (0.35 + 1.1 * Math.sqrt(age / 0.11)), h = size * 1.5 * Math.sin(Math.PI * clamp01(0.12 + age / 0.125));
        crowns.place(i, live > 0 ? spot : [0, -90, 0], [r, Math.max(1e-4, h), r], [0, turn + n, 0]);
        fly[i]!.forEach(({a, out, up, r: big}, k) => { const s = age, g = y + up * s * 1.15 - 4.9 * s * s + size * 0.5; beads.place(i * EACH + k, s < 0.24 && g > y ? [spot[0] + Math.cos(a) * (size * 0.8 + out * s), g, spot[2] + Math.sin(a) * (size * 0.8 + out * s)] : [0, -90, 0], [big, big, big]); });
      });
      crowns.commit(); beads.commit();
    },
  };
}

export function createPier(stage: Stage, lit: Lit) {
  const {three} = stage, random = seededRandom(stage.seed + 17);
  // 湿木头：积水的地方照得出两条光和一盏盏路灯
  const bulbs = BULBS.map(([x, y, z]) => `vec3(${x.toFixed(2)}, ${y.toFixed(2)}, ${z.toFixed(2)})`), LANTERNS = /* glsl */ `
    vec3 lanterns(vec3 p, vec3 n){ vec3 sum = vec3(0.); vec3 at[${bulbs.length}]; ${bulbs.map((one, i) => `at[${i}] = ${one};`).join(' ')} for (int i = 0; i < ${bulbs.length}; i++) { vec3 to = at[i] - p; float d2 = dot(to, to); sum += max(dot(n, to*inversesqrt(d2)), 0.)/(1. + d2*.6); } return vec3(1., .5, .18)*sum*2.6; }
    vec3 lanternsIn(vec3 p, vec3 r, float soft){ vec3 sum = vec3(0.); vec3 at[${bulbs.length}]; ${bulbs.map((one, i) => `at[${i}] = ${one};`).join(' ')} for (int i = 0; i < ${bulbs.length}; i++) { vec3 to = at[i] - p; float k = max(dot(to, r), .01), miss = length(to - r*k), wide = .12 + soft*k; sum += exp(-miss*miss/(wide*wide))*.03/(wide*wide); } return vec3(1., .52, .2)*sum; }`;
  const wet = {uniforms: lit, declare: BEAMS_GLSL + LANTERNS};
  const many = Math.floor((SPAN.to - SPAN.from) / 0.172), planks = createSolids(stage, {
    geometry: block(three, [WIDE, 0.07, 0.16], 0.008), count: many, color: hex('#54443a'), roughness: 0.5, ...wet, pick: () => [random(), random(), random(), random()],
    surface: /* glsl */ `{
      float along = vWorld.x + vPick.x*9., over = vWorld.z*6.; vec4 g = texture2D(uNoise, vec2(along*.22, over*.9 + vPick.y*5.)), f = texture2D(uNoise, vec2(along*.9, over*3.1 + vPick.z*5.)), pool = texture2D(uNoise, vWorld.xz*.19 + .3);
      albedo *= (.5 + .55*vPick.y)*(.55 + .5*g.g + .5*f.b); albedo = mix(albedo, albedo*vec3(.75, .95, .6), smoothstep(.5, .75, pool.g)*.5);
      float gap = smoothstep(.066, .08, abs(vLocal.z)), nail = smoothstep(.013, .009, length(vec2(abs(vLocal.x) - ${(WIDE / 2 - 0.14).toFixed(2)}, abs(vLocal.z) - .035))); albedo = mix(albedo*(1. - .6*gap), vec3(.05, .045, .04), nail);
      float up_ = smoothstep(.6, .95, n.y), damp = up_*mix(.35, 1., smoothstep(.36, .54, pool.r*.75 + g.r*.3 + .05*f.g))*(1. - gap); albedo *= mix(.7, .36, damp); rough = mix(.42, .09, damp);
      vec3 flat_ = n; n = ownBump(n, 2.2, mix(.006, .0006, damp)); vec3 view = normalize(cameraPosition - vWorld), r = reflect(-view, normalize(mix(n, flat_, .6*damp))); float fres = .05 + .95*pow(1. - max(dot(n, view), 0.), 5.);
      glow += albedo*(beams(vWorld, n) + lanterns(vWorld, n)) + (beamsIn(vWorld, r, mix(.16, .018, damp)) + lanternsIn(vWorld, r, mix(.22, .05, damp)))*fres*mix(.7, 1.6, damp)*(.4 + .6*up_);
    }`,
  });
  for (let i = 0; i < many; i += 1) planks.place(i, [MIDDLE + (random() - 0.5) * 0.05, DECK - 0.035 + (random() - 0.5) * 0.008, 2000 - SPAN.from - (i + 0.5) * 0.172], [1, 1, 1], [(random() - 0.5) * 0.02, (random() - 0.5) * 0.004, 0]);
  planks.commit();

  // ---- 桥帮、护木、桩子、栏杆
  const wood = '{ vec4 g = ownNoise(.8), f = ownNoise(3.); albedo *= .5 + .6*g.g + .4*(f.b - .3); rough = mix(.3, .6, g.r); n = ownBump(n, 1.6, .012); vec3 view = normalize(cameraPosition - vWorld), r = reflect(-view, n); glow += albedo*(beams(vWorld, n) + lanterns(vWorld, n)) + (beamsIn(vWorld, r, .12) + lanternsIn(vWorld, r, .2))*(.04 + .5*pow(1. - max(dot(n, view), 0.), 5.)); }';
  const long = SPAN.to - SPAN.from, mid = 2000 - (SPAN.from + SPAN.to) / 2, timbers = createSolids(stage, {geometry: block(three, [1, 1, 1], 0.02), count: 6, color: hex('#4d3a28'), roughness: 0.5, ...wet, surface: wood});
  [-1, 1].forEach((k, i) => { timbers.place(i * 2, [MIDDLE + k * (WIDE / 2 - 0.12), DECK + 0.09, mid], [0.2, 0.18, long]); timbers.place(i * 2 + 1, [MIDDLE + k * (WIDE / 2 - 0.3), DECK - 0.26, mid], [0.26, 0.38, long]); });
  timbers.place(4, [MIDDLE, DECK + 0.09, 2000 - SPAN.to + 0.1], [WIDE - 0.45, 0.18, 0.2]); timbers.place(5, [MIDDLE, DECK - 0.26, 2000 - SPAN.to + 0.2], [WIDE, 0.38, 0.26]);
  timbers.commit();
  const rows = Math.floor(long / 3.6), piles = createSolids(stage, {geometry: new three.CylinderGeometry(0.15, 0.17, 5, 28, 6), count: rows * 2, color: hex('#3f3226'), roughness: 0.6, ...wet, surface: wood});
  for (let i = 0; i < rows * 2; i += 1) piles.place(i, [MIDDLE + (i % 2 ? 1 : -1) * (WIDE / 2 - 0.3), DECK - 2.5 - 0.1, 2000 - SPAN.to + 0.5 + Math.floor(i / 2) * 3.6]);
  piles.commit();

  // ---- 路灯：铸铁的杆，六面玻璃的灯头
  const shop = createWorkshop(stage, {size: 3.4}), iron = skins.paint(hex('#1d2624')), dark = skins.iron(hex('#23282a'));
  shop.turned([[0.17, 0], [0.17, 0.1], [0.13, 0.14], [0.12, 0.42], [0.09, 0.5], [0.1, 0.54], [0.065, 0.6], [0.05, 1.5], [0.045, 2.5], [0.07, 2.54], [0.07, 2.58], [0.045, 2.62], [0.05, 2.74], [0.12, 2.79], [0.15, 2.8], [0.15, 2.83]], iron);
  for (let i = 0; i < 6; i += 1) { const a = (i / 6) * Math.PI * 2, [c, s] = [Math.cos(a), Math.sin(a)]; shop.tube([[c * 0.13, 2.82, s * 0.13], [c * 0.185, 3.2, s * 0.185]], 0.011, dark); }
  shop.turned([[0.215, 3.19], [0.225, 3.2], [0.225, 3.225], [0.15, 3.3], [0.06, 3.36], [0.05, 3.42], [0.028, 3.44], [0.034, 3.47], [0, 3.5]], iron);
  shop.tube([[-0.3, 2.6, 0], [0.3, 2.6, 0]], 0.014, dark);
  const lamps = shop.build({count: BULBS.length, grime: 0.3, dust: 0, ...wet, surface: '{ vec3 view = normalize(cameraPosition - vWorld), r = reflect(-view, n); rough = min(rough, .3); glow += albedo*(beams(vWorld, n)*1.2 + vec3(1., .5, .18)*.5*smoothstep(2.2, 2.9, vLocal.y)) + beamsIn(vWorld, r, .1)*(.06 + .6*pow(1. - max(dot(n, view), 0.), 5.)); }'});
  const panes = createSolids(stage, {geometry: new three.CylinderGeometry(0.175, 0.125, 0.36, 6, 1, true).toNonIndexed(), count: BULBS.length, color: [0.05, 0.04, 0.03], roughness: 0.15, surface: '{ float core = exp(-pow(length(vec2(vLocal.y + .04, 0.))*5.5, 2.)); vec3 view = normalize(cameraPosition - vWorld); glow = vec3(1., .52, .17)*(1. + 3.6*core*pow(abs(dot(n, view)), 1.5)); }'});
  panes.mesh.geometry.computeVertexNormals();
  BULBS.forEach(([x, , z], i) => { lamps.place(i, [x, DECK, z]); panes.place(i, [x, DECK + 3.01, z]); });
  lamps.commit(); panes.commit();
  // 灯和灯之间垂着一条缆绳
  const line = (from: V3, to: V3) => new three.TubeGeometry(new three.CatmullRomCurve3(Array.from({length: 13}, (_, i) => { const u = i / 12; return new three.Vector3(from[0], from[1] - 0.36 * 4 * u * (1 - u), from[2] + (to[2] - from[2]) * u); })), 48, 0.021, 10);
  const cords = [-1, 1].map(k => { const solid = createSolids(stage, {geometry: line([0, 0, 0], [0, 0, 11.2]), count: 4, color: hex('#8d7a58'), roughness: 0.75, ...wet, surface: '{ float a = atan(vLocal.y, vLocal.x); albedo *= .5 + .6*smoothstep(-.4, .6, sin(vLocal.z*160. + a*1.)); glow += albedo*(beams(vWorld, n) + lanterns(vWorld, n)); }'}); POSTS.slice(1).forEach((s, i) => solid.place(i, [MIDDLE + k * SIDE, DECK + 0.98, 2000 - s], [1, 1, (s - POSTS[i]!) / 11.2])); solid.commit(); return solid; });

  // ---- 伞、伞边挂着的水、雨、水花
  const umbrella = createUmbrella(stage, lit, hex('#b5210f')), rain = createRain(stage, lit), look = water(lit);
  const RIBS = 8, CHAIN = 5, drips = createSolids(stage, {...look, geometry: new three.SphereGeometry(1, 20, 16), count: RIBS * (CHAIN + 1) + 1, detail: 0});
  const spots = Array.from({length: 420}, () => { const near = random() < 0.62, x = PERSON[0] + (random() - 0.5) * (near ? 5.6 : 6), z = PERSON[2] + (random() - 0.5) * (near ? 8 : 26) + (near ? 0 : 5); return {at: [x, DECK + 0.002, z] as V3, size: 0.012 + 0.016 * random()}; }).filter(({at: [x, , z]}) => Math.hypot(x - PERSON[0], z - PERSON[2]) > 0.62 && z > 2000 - SPAN.to + 0.3);
  const onDeck = createSplashes(stage, lit, spots);
  const solids: Solids[] = [planks, timbers, piles, lamps, panes, ...cords, ...umbrella.solids, drips, rain.solid, ...onDeck.solids];
  return {
    solids, casters: [planks, lamps, ...umbrella.solids], covered: [planks, timbers, lamps, ...umbrella.solids], objects: solids.map(one => one.mesh),
    /** hand 是握伞的那只手在哪，palm 是接雨的那只手 */
    update(clock: number, quick: number, eye: V3, hand: V3, palm: V3, height: number, seen: {pier: boolean; rain: boolean}) {
      for (const one of solids) one.mesh.visible = seen.pier;
      if (!seen.pier) return;
      const rimOf = umbrella.place(hand, 0.12);
      rain.solid.mesh.visible = seen.rain; drips.mesh.visible = seen.rain;
      for (const one of onDeck.solids) one.mesh.visible = seen.rain;
      if (!seen.rain) return;
      rain.update(clock, quick, eye, height);
      onDeck.update(clock, 1);
      for (let i = 0; i < RIBS; i += 1) {
        const rimAt = rimOf((i / RIBS) * Math.PI * 2), every = 0.12 + 0.03 * ((i * 5) % 3), phase = (clock / every + i * 0.37) % 1;
        const swell = 0.0035 + 0.0045 * phase;
        drips.place(i * (CHAIN + 1), [rimAt[0], rimAt[1] - swell * 0.8, rimAt[2]], [swell, swell * (1.15 + 0.5 * phase), swell]);
        for (let k = 0; k < CHAIN; k += 1) { const s = (phase + k) * every, y = rimAt[1] - 0.012 - 4.9 * s * s, r = 0.0062 - 0.0005 * k; drips.place(i * (CHAIN + 1) + 1 + k, y > DECK ? [rimAt[0], y, rimAt[2]] : [0, -90, 0], [r, r * (1.05 + 0.12 * Math.sin(s * 60)) + quick * 0.004 * 9.8 * s, r]); }
      }
      const fall = Math.max(0, 0.075 - Math.max(0, clock - 2.146) * 1.2); drips.place(RIBS * (CHAIN + 1), [palm[0], palm[1] + 0.03 + fall, palm[2]], [0.0125, 0.0115, 0.0125]);   // 正要落进手心的一颗
      drips.commit();
    },
    dispose() { for (const one of solids) one.dispose(); },
  };
}

/** 海上两排浮标，灯一明一暗，外头泊着几条点着灯的渔船，光从中间冲过去 */
export function createBuoys(stage: Stage) {
  const {three} = stage, random = seededRandom(stage.seed + 23), spots = Array.from({length: 34}, (_, i) => { const s = 250 + 46 * i; return {x: middle(s)[0] + (i % 2 ? 1 : -1) * (7.5 + s * 0.011), z: 2000 - s, late: random() * 6.28}; });
  const profile = [[0, -1], [0.7, -0.9], [0.95, -0.2], [0.95, 0.35], [0.85, 0.5], [0.3, 0.62], [0.2, 0.7], [0.16, 2.1], [0.26, 2.14], [0.26, 2.24], [0.1, 2.28], [0, 2.28]].map(([r, h]) => new three.Vector2(r!, h!));
  const body = createSolids(stage, {geometry: new three.LatheGeometry(profile, 40), count: spots.length, color: hex('#8c2418'), roughness: 0.4, surface: '{ vec4 g = ownNoise(1.3); albedo = mix(albedo, vec3(.55), step(.02, vLocal.y)*step(vLocal.y, .22)); albedo *= .6 + .7*g.g; rough = .2 + .4*g.r; glow += vec3(1., .12, .04)*.12*smoothstep(1.2, 2.2, vLocal.y); }'});
  const light = createSolids(stage, {geometry: new three.SphereGeometry(0.2, 20, 16), count: spots.length, color: [0.05, 0.01, 0.01], roughness: 0.2, uniforms: {}, surface: 'glow = vec3(1., .16, .05)*6.;'});
  // ---- 渔船：翘头的木壳、一间小舱、一根桅杆，桅顶和舱窗亮着
  const shop = createWorkshop(stage, {size: 9}), paint = skins.paint(hex('#1f4a5c')), pale = skins.plain(hex('#c9c2b2'), 0.6), brown = skins.wood(hex('#6a4526')), lamp = skins.plain(hex('#ffb060'), 0.5);
  shop.loft([[-4.6, 0.5, 1.5, 1.35], [-3.6, 1.5, 1.7, 0.95], [-1.6, 2.4, 1.6, 0.62], [0.8, 2.6, 1.5, 0.5], [3, 2.3, 1.5, 0.55], [4.2, 1.8, 1.5, 0.7]].map(([z, wide, tall, y]) => ({at: [0, y!, z!] as V3, wide: wide!, tall: tall!, square: 2.6})), paint);
  shop.box([1.7, 1.5, 2.1], pale, {at: [0, 1.95, 1.9]}); shop.box([2, 0.12, 2.5], brown, {at: [0, 2.76, 1.85]}); shop.tube([[0, 1, -1], [0, 5.6, -1.1]], [0.09, 0.05], brown); shop.tube([[0, 1.7, -0.9], [0, 4.4, 2.2]], 0.045, brown);
  shop.tube([[0, 5.4, -1.1], [0, 2.1, -4.5]], 0.018, brown); shop.tube([[0, 5.4, -1.1], [0, 2.8, 3]], 0.018, brown);
  for (const k of [-1, 1]) for (const z of [1.3, 2.4]) shop.box([0.05, 0.55, 0.6], lamp, {at: [k * 0.86, 2.1, z]});
  shop.box([0.9, 0.5, 0.05], lamp, {at: [0, 2.15, 0.83]}); shop.add(new three.SphereGeometry(0.17, 20, 14), lamp, {at: [0, 5.75, -1.1]});
  const fleet = Array.from({length: 9}, (_, i) => { const s = 330 + 165 * i + 40 * random(); return {x: middle(s)[0] + (i % 2 ? -1 : 1) * (17 + 14 * random() + s * 0.009), z: 2000 - s, turn: random() * 6.28, late: random() * 6.28}; });
  const boats = shop.build({count: fleet.length, grime: 0.4, dust: 0, surface: 'if (albedo.r > .9 && albedo.b < .3) glow += vec3(1., .5, .16)*3.4;'});
  return {
    objects: [body.mesh, light.mesh, boats.mesh],
    update(clock: number, seen: boolean) {
      body.mesh.visible = light.mesh.visible = boats.mesh.visible = seen;
      if (!seen) return;
      spots.forEach(({x, z, late}, i) => { const tip = 0.1 * Math.sin(clock * 1.3 + late), y = 0.1 * Math.sin(clock + late), on = Math.sin(clock * 3 + late) > -0.3 ? 1 : 0.35; body.place(i, [x, y, z], [1, 1, 1], [tip, late, tip * 0.7]); light.place(i, [x - 2.4 * tip * 0.7, y + 2.42, z + 2.4 * tip], [on, on, on]); });
      fleet.forEach(({x, z, turn, late}, i) => boats.place(i, [x, -0.25 + 0.12 * Math.sin(clock + late), z], [1, 1, 1], [0.04 * Math.sin(clock * 0.9 + late), turn, 0.05 * Math.sin(clock * 1.1 + late)]));
      body.commit(); light.commit(); boats.commit();
    },
    dispose() { body.dispose(); light.dispose(); boats.dispose(); },
  };
}
