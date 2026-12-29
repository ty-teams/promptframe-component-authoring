/**
 * 只看身边六七只：傍晚的湖上，几万只椋鸟揉成一团，谁也不撞谁。镜头扎进鸟群，时间停住，一只鸟和离它最近的七只连上线；时间一放开，它一拐弯，七只跟着拐，一浪传遍整群。
 * 出处：在罗马实地拍的椋鸟群，每只平均跟着身边六到七只走，不管离得远近（Ballerini 等，2008，PNAS）。画面里连七根线。
 *
 * 适合：很多个体凑成一个整体的事：鸟群鱼群、人潮、车流、谣言、细胞。要说“没人指挥，凭什么这么齐”，就是它。别用：只有几个主角、要看清每个人表情的戏。
 *
 * 几个亮点，都能单独拿走：
 *   几万只鸟          stage/swarm.ts。FLOCK 里改多少只、多挤、怎么飞、谁先拐
 *   钻进去再退出来    SEAT：离主角多远、从哪边看。远近按倍数走，从一百多米到三米，快慢才匀
 *   停住的那一刻      PACE：鸟群自己的时间走多快，写 0 就定在半空，镜头照样能动
 *   连上七只          LINKS，真的去量谁离它最近，不是摆出来的
 */
import {cinema, studio} from '../stage/cinema';
import {add, clamp01, curve, ease, hex, mix, scale, type V3} from '../stage/maths';
import {createPage} from '../stage/page';
import {createSky} from '../stage/sky';
import {createSolids} from '../stage/solids';
import {birdShape, createSwarm, flockOf} from '../stage/swarm';
import {createText} from '../stage/text';
import {sunAt, type Timeline} from '../stage/timeline';
import {createWater} from '../stage/water';
import type {Light, Path, World} from '../stage/types';

const LONG = 14;
// ------------------------------------------------------------ 鸟群自己的时间：照常飞，扎进去以后慢下来，停两秒多，再放开
const PACE = curve([0, 4.6, 6.5, 8.9, 9.6, 12.4, LONG], [1, 1, 0, 0, 0.75, 0.75, 0.9]);
const CLOCK = (() => { const sum = [0]; for (let i = 1; i <= LONG * 60; i += 1) sum.push(sum[i - 1]! + PACE((i - 0.5) / 60) / 60); return (t: number) => { const x = clamp01(t / LONG) * (sum.length - 1), i = Math.min(sum.length - 2, Math.floor(x)); return mix(sum[i]!, sum[i + 1]!, x - i); }; })();
const [STILL, FREE] = [6.5, 8.9];
const FLOCK = flockOf({
  count: 30000, size: [37, 10.5, 15], gap: 1.05, first: [18.17, -2.89, 5.51], lasts: 14,
  travel: s => [-34 + 8.5 * s, 27 + 2.5 * Math.sin(s * 0.5), 6 * Math.sin(s * 0.35)],
  turn: {when: CLOCK(FREE) + 0.05, by: [-9, 5, -5], speed: 21},
});
const HERO = FLOCK.first, STOP = CLOCK(STILL), NEAR = FLOCK.nearest(HERO, STOP, 7);
/** 镜头：离主角多远、在它哪一边（度）、比它高多少度；看向主角几成，剩下的看整群 */
const SEAT: {t: number; away: number; side: number; up: number; aim: number}[] = [
  {t: 0, away: 106, side: 4, up: -12, aim: 0}, {t: 2.4, away: 92, side: 8, up: -12, aim: 0.06}, {t: 4.4, away: 26, side: 22, up: -7, aim: 0.75}, {t: 5.6, away: 6, side: 34, up: -2, aim: 1},
  {t: 6.7, away: 2.7, side: 38, up: -1, aim: 1}, {t: 9, away: 2.7, side: 38, up: -1, aim: 1}, {t: 9.8, away: 18, side: 26, up: -8, aim: 0.7}, {t: 11.4, away: 96, side: 6, up: -12, aim: 0}, {t: LONG, away: 110, side: 4, up: -12, aim: 0},
];

type Sky = Path & {now(t: number): number};
function createPath(timeline: Timeline): Sky {
  const now = (t: number) => (t * LONG) / timeline.total, of = (pick: (one: typeof SEAT[number]) => number) => curve(SEAT.map(one => one.t), SEAT.map(pick));
  const [away, side, up, aim] = [of(one => Math.log(one.away)), of(one => one.side), of(one => one.up), of(one => one.aim)];
  const cameraAt = (real: number) => {
    const t = now(real), s = CLOCK(t), hero = FLOCK.where(HERO, s), middle = FLOCK.travel(s), k = aim(t), far = Math.exp(away(t)), [a, b] = [side(t), up(t)].map(x => (x * Math.PI) / 180) as [number, number];
    const held = add(scale(hero, k), scale([middle[0] * 0.75, middle[1], 0], 1 - k));   // 离得远时不跟着某一只
    const eye = add(held, [far * Math.sin(a) * Math.cos(b), far * Math.sin(b), far * Math.cos(a) * Math.cos(b)]); eye[1] = Math.max(eye[1], 2.4);
    const look = add(scale(hero, k), scale([middle[0] * 0.8, 15, 0], 1 - k));
    return {eye, look, up: [0, 1, 0] as V3, fov: mix(42, 38, k), near: 0.08, far: 6000};
  };
  const light: Light = {sun: sunAt(3.2, 15), sunColor: [3.8, 1.6, 0.55], zenith: [0.045, 0.085, 0.2], horizon: [0.62, 0.3, 0.17], glow: [1.3, 0.52, 0.14], fog: 0};
  return {timeline, now, cameraAt, lightAt: () => light, subjectAt: real => FLOCK.where(HERO, CLOCK(now(real)))};
}

const air = {haze: 1 / 5200, veil: 0.4, disc: 1, stars: 0};
export const world: World<Sky> = {
  story: {
    title: '只看身边六七只', description: '几万只椋鸟怎么不撞上：没有谁在指挥，每只只看身边六七只。',
    beats: [{id: 'flock', seconds: 3, label: '几万只，揉成一团'}, {id: 'into', seconds: 3.5, label: '扎进鸟群'}, {id: 'seven', seconds: 2.4, label: '停住：一只，和身边七只'}, {id: 'wave', seconds: 5.1, label: '它一拐，一浪传遍整群'}],
    words: {ask: '几万只，怎么不撞上？', seven: '每一只，\n只看身边六七只', last: '没有谁在指挥'}, narration: [],
    sound: {spaces: [{from: ['flock', 0], kind: 'field'}], layers: [   // 远听是叫声，钻进去是翅膀；时间一停，翅膀往下一沉就没了，只剩很远的一点叫声；一放开，整群扑过来
        {kind: 'starlings', from: ['flock', 0], to: ['into', 0.7], gain: [0.7, 0.35]}, {kind: 'starlings', from: ['into', 0.6], to: ['seven', 1], gain: 0.07}, {kind: 'starlings', from: ['wave', 0.12], to: ['wave', 1], gain: [0.3, 0.6]},
        {kind: 'wings', from: ['flock', 0], to: ['into', 0.35], gain: [0.1, 0.35]}, {kind: 'wings', from: ['into', 0.15], to: ['seven', 0, 0.3], gain: [0.5, 1.4], pitch: [[['into', 0.2], 1.05], [['into', 0.6], 1], [['into', 1], 0.4]]},
        {kind: 'wings', from: ['wave', 0], to: ['wave', 0.45], gain: [1.5, 0.5], pitch: [[['wave', 0], 0.7], [['wave', 0.1], 1.1], [['wave', 0.45], 1]]}, {kind: 'wings', from: ['wave', 0.35], to: ['wave', 1], gain: [0.5, 0.12]},
        {kind: 'breeze', from: ['wave', 0], to: ['wave', 0.55], gain: [0.55, 0.04], pitch: [[['wave', 0], 1.5], [['wave', 0.2], 2], [['wave', 0.55], 1.6]]},   // 那道浪带起来的一阵风
      ], hits: [...NEAR.map((_, i) => ({kind: 'tine' as const, at: ['seven', 0, 0.45 + i * 0.17] as const, gain: 0.3, note: [293.7, 329.6, 370, 440, 493.9, 587.3, 659.3][i]!})), ...[[0.42, 0.45], [0.56, 0.7], [0.66, 0.9], [0.77, 0.7], [0.89, 0.45]].map(([at, gain]) => ({kind: 'flit' as const, at: ['into', at!] as const, gain: gain!})), {kind: 'flit', at: ['wave', 0, 0.15], gain: 0.9}, {kind: 'flit', at: ['wave', 0, 0.45], gain: 0.6}], sprinkles: [], pads: [{from: ['seven', 0], to: ['wave', 0.1], notes: [146.8, 220], gain: 0.22}]},
  },
  air, createPath,
  look: cinema<Sky>({grade: {...studio, exposure: 1.05, bloomFrom: 1.2, bloom: 0.34, contrast: 1.1, vignette: 0.12, saturation: 1.05, shutter: 0.4, contact: 0, grain: 0.02}, air,
    // 停住的那几秒，焦点落在主角和它的七只上，别的鸟都虚下去
    extras: () => ({focus: (path, real) => { const t = path.now(real), {eye} = path.cameraAt(real); return {distance: Math.hypot(...add(eye, scale(FLOCK.where(HERO, CLOCK(t)), -1))), blur: 0.5 * ease(5.6, STILL, t) * (1 - ease(FREE, FREE + 0.5, t))}; }}),
  }),
  build(stage) {
    const {three, words} = stage, sky = createSky(three, stage.noise, stage.air);
    const water = createWater(stage, {deep: [0.012, 0.022, 0.035], shallow: [0.05, 0.036, 0.034], shape: 'open = .16; sparkle = .5;', paint: WATER});
    const flock = createSwarm(stage, FLOCK, {near: birdShape(three), detail: 4.6, paint: STARLING});
    // 对岸：远近两道树影，贴着水面一条黑边，天和水才分得开。高低、疏密都由噪声定，树缝里透着天
    const shore = [900, 830].map((far, i) => { const one = createSolids(stage, {geometry: new three.CylinderGeometry(far, far, 40, 96, 1, true, Math.PI * 0.55, Math.PI * 0.9).translate(0, 20, 0), count: 1, color: hex(i ? '#0b0c0b' : '#1a1719'), roughness: 1, surface: SHORE.split('SEED').join(`${i * 7.3 + 1.1}`)}); one.commit(); return one; });
    const links = createSolids(stage, {geometry: new three.CylinderGeometry(1, 1, 1, 6, 1).translate(0, 0.5, 0), count: 7, color: [0, 0, 0], surface: 'glow = vec3(4.2, 2.1, .62);'});
    const [from, to, spin, up, matrix, size] = [new three.Vector3(), new three.Vector3(), new three.Quaternion(), new three.Vector3(0, 1, 0), new three.Matrix4(), new three.Vector3()];
    const page = createPage(three), white = hex('#fff8ec');
    const put = (text: string, tall: number, x: number, y: number) => page.add(createText(three, {text, size: tall, color: white, family: 'title', spacing: 2}), x, y);
    const [ask, seven, last] = [put(words.ask ?? '', 62, 80, 610), put(words.seven ?? '', 58, 80, 130), put(words.last ?? '', 70, 80, 610)];
    return {
      objects: [sky.mesh, water.mesh, ...shore.map(one => one.mesh), ...flock.meshes, links.mesh, page.group],
      update(path, real) {
        const t = path.now(real), s = CLOCK(t), camera = path.cameraAt(real), gone = ease(FREE + 0.1, FREE + 0.5, t);
        const reach = NEAR.map((_, i) => ease(0, 0.28, t - STILL - 0.35 - i * 0.17));
        flock.update(s, camera.eye, i => i === HERO ? 0.8 * ease(STILL - 0.1, STILL + 0.3, t) * (1 - gone) : NEAR.includes(i) ? 0.34 * reach[NEAR.indexOf(i)]! * (1 - gone) : 0);
        from.set(...FLOCK.where(HERO, s));
        links.mesh.visible = t > STILL && gone < 1;
        NEAR.forEach((one, i) => { to.set(...FLOCK.where(one, s)).sub(from); const long = to.length(), thick = 0.0022 * (1 - gone); links.mesh.setMatrixAt(i, matrix.compose(from, spin.setFromUnitVectors(up, to.normalize()), size.set(thick, long * reach[i]! + 1e-4, thick))); });
        links.commit();
        ask.rise((t - 0.5) / 0.9, (t - 3) / 0.5); seven.rise((t - 7.1) / 0.9, (t - 9) / 0.4); last.rise((t - 11.4) / 0.9);
        page.follow(camera);
      },
      resize: water.setSize,
      dispose() { for (const part of [sky, water, ...shore, flock, links, page]) part.dispose(); },
    };
  },
};

/** 树影：树冠一团一团，偶尔冒出一棵瘦高的，缺口处只剩芦苇那么矮 */
const SHORE = /* glsl */ `{
  float x = atan(vWorld.x, -vWorld.z)*length(vWorld.xz) + SEED*400., y = vWorld.y;
  float mass = smoothstep(.40, .68, textureLod(uNoise, vec2(x/1500., SEED), 0.).r), crown = textureLod(uNoise, vec2(x/210., SEED + .3), 0.).g, twig = textureLod(uNoise, vec2(x/38., SEED + .6), 0.).b, leaf = textureLod(uNoise, vec2(x, y*1.4)/13., 0.).b;
  float cell = floor(x/29.), at = (cell + .3 + .4*dice(cell).x)*29., lone = step(.72, dice(cell).y)*(3. + 5.*dice(cell).z)*exp(-pow((x - at)/(1.6 + 1.5*dice(cell).x), 2.));
  float high = 1.1 + 1.1*twig + mass*(1.5 + 8.*smoothstep(.25, .8, crown) + 2.6*(twig - .5)) + lone*(.4 + .6*mass) + (leaf - .5)*1.9;
  if (y > high || (leaf > .80 && y > high*.45)) discard;
  rough = 1.; n = vec3(0., 0., 1.);
}`;
/** 水面的倒影自己重取一遍：横着的细浪把它一段段错开、打碎，不留竖道；太亮的地方整体压下来，橙色才不会截成黄绿 */
const WATER = /* glsl */ `{
  vec2 chop = wave(vec2(p.x*.05, p.y*.34) + uTime*vec2(.008, .03))*.6 + wave(vec2(p.x*.17, p.y*1.1) - uTime*vec2(.015, .05))*.5; chop *= mix(1., .2, smoothstep(80., 350., far)); vec3 sum = vec3(0.);
  for (int i = 0; i < 6; i++) {
    float s = (float(i) + .5 + shift)/6. - .5; vec3 one = texture2D(uMirrorMap, clamp(mirrorUv + bend + vec2(chop.x*.012 + s*.010, chop.y*.030 + s*.030), .002, .998)).rgb;
    sum += one*min(1., mix(4., 1.1, smoothstep(12., 60., far))/max(max(one.r, one.g), .001));
  }
  color += (sum/6. - mirror)*clamp(fresnel*1.02, 0., 1.);
}`;
/** 椋鸟：黑底泛绿泛紫，身上一粒粒米色的星点，嘴是黄的，翅膀上一根根羽毛 */
const STARLING = /* glsl */ `
  float part = vWing.y;
  if (part > 2.5) { albedo = vec3(.42, .27, .05); gloss = .4; }
  else if (part < .5) {
    float turn = dot(n, -ray); albedo = mix(vec3(.010, .034, .026), vec3(.034, .010, .040), smoothstep(.25, .8, turn + .25*sin(vBody.z*60.)));
    vec2 q = vec2(atan(vBody.x, vBody.y)*2.6 + .5*mod(floor(vBody.z*150.), 2.), vBody.z*150.), f = fract(q) - .5; f += (dice(floor(q)).xy - .5)*.3;
    float dot_ = smoothstep(.26, .14, length(f*vec2(1., .8))); albedo = mix(albedo, vec3(.42, .34, .22), dot_*.8); gloss = .8; edge = dot_*.5;
    if (length(vec2(vBody.z + .083, vBody.y - .0105)) < .0026 && abs(vBody.x) > .006) { albedo = vec3(.002); gloss = 3.; }
  } else {
    float along = part < 1.5 ? vWing.x*120. + vWing.z*3. : (vBody.x + .03)*160., quill = abs(fract(along) - .5)*2., tip = part < 1.5 ? vWing.z : (vBody.z - .05)/.054;
    if (part < 1.5 && tip > .88 + .12*(1. - quill*quill)) discard;
    albedo = mix(vec3(.030, .024, .022), vec3(.018, .026, .030), smoothstep(.5, .2, tip)); albedo = mix(albedo, vec3(.20, .14, .08), smoothstep(.72, .98, quill)*.75); gloss = .4; edge = .04 + .5*smoothstep(.75, .98, quill)*smoothstep(.2, .8, tip) + .8*smoothstep(.9, 1., tip) + .9*smoothstep(.08, .0, tip);
  }`;
