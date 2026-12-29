/**
 * 同一条渔船，翻过去是另一个年代：海还在的时候；整幅画面像一块牌翻过去，海没了，船躺在沙地上；再一块块翻回来，水又到了船边。
 * 三幕是同一个机位、同一条船，镜头一直绕着它慢慢走，换掉的只有年代。翻牌的理由在事情里：这是同一个地方的另一面。
 *
 * 适合：同一处的从前和现在，一件事的正面和背面，两种结局。别用：两边没有关系的地方，翻过去观众会找不到北。
 *
 * 几个亮点，都能单独拿走：
 *   整块翻、一块块翻   stage/boards.ts，幕表里各写一行，见文件最后的 scenes
 *   新船和锈船         flip/trawler.ts，一个 old 从 0 到 1
 *   干掉的海底         createSeabed：龟裂的泥、盐霜、船边堆起来的沙、贴着地跑的沙流
 *   同一个机位三个年代 AROUND。三幕共用它，翻过去的那一刻两边才对得上
 */
import {studio} from '../../../stage/cinema';
import {clamp01, curve3, ease, hex, seededRandom, type V3} from '../../../stage/maths';
import {createFilm, type Scene} from '../../../stage/scenes';
import {createSea, createSwell} from '../../../stage/sea';
import {createSky} from '../../../stage/sky';
import {createShadow, createSolids} from '../../../stage/solids';
import {hourLight} from '../../../stage/timeline';
import type {Grade, Light, Stage, Story} from '../../../stage/types';
import {createGulls} from '../../dive/gulls';
import {createTrawler, LONG} from './trawler';

// ------------------------------------------------------------ 一共几秒，镜头怎么绕
const SEA = 3.9, DRY = 4.1, BACK = 4;
const TOTAL = SEA + DRY + BACK;
const AROUND = {eye: curve3([0, TOTAL * 0.5, TOTAL], [[-12.6, 2.3, -22.5], [-18.8, 2, -18.6], [-22.4, 2.8, -11.4]]), look: curve3([0, TOTAL * 0.5, TOTAL], [[0.4, 2.7, -1.6], [0.5, 3, -0.6], [0, 3.3, -0.9]]), fov: 40};
/** 三条船，头一条是主角。[x, z, 朝哪] */
const FLEET: [number, number, number][] = [[0, 0, 0.12], [31, 24, -0.75], [52, -13, 1.9]];
/** 躺在沙地上时：埋多深、往哪边歪 */
const LIES: {down: number; pitch: number; roll: number}[] = [{down: 0.15, pitch: 0.035, roll: 0.17}, {down: -0.1, pitch: -0.05, roll: -0.24}, {down: 0.1, pitch: 0.06, roll: 0.2}];
const GROUND = -1.75;

type Parts = {beats: Story['beats']; light: Light; grade: Grade; sound: Scene['sound']; build: Scene['build']};
const scene = ({light, ...rest}: Parts): Scene => ({
  ...rest,
  createPath: () => ({cameraAt: t => ({eye: AROUND.eye(t), look: AROUND.look(t), up: [0, 1, 0], fov: AROUND.fov, near: 0.3, far: 6000}), lightAt: () => light}),
});

// ------------------------------------------------------------ 有海的时候
const swell = createSwell({height: 0.6, from: 235});
const afloat = (hull: V3, trim: V3, lamp: number, deep: V3): Scene['build'] => stage => {
  const {three} = stage, sky = createSky(three, stage.noise, stage.air), boats = createTrawler(stage, {count: FLEET.length, paint: hull, trim});
  const sea = createSea(stage, {swell, deep}), gulls = createGulls(stage, 9, {around: [6, 0, 4], high: [6.5, 15], wide: [7, 22]});
  const lamps = createSolids(stage, {geometry: new three.SphereGeometry(0.13, 16, 12), count: FLEET.length * 2, color: [1, 0.8, 0.5], surface: `glow = vec3(9., 5.6, 2.4)*${lamp.toFixed(2)};`});
  const shadow = createShadow(stage, [...boats.solids, ...gulls.solids], {center: [0, 2, 0], reach: 17, size: 2048, soft: 0.02});
  shadow.cover(sea, ...boats.solids, ...gulls.solids);
  const spot = new three.Vector3(), turned = new three.Euler();
  return {
    objects: [shadow.mesh, sky.mesh, sea.mesh, lamps.mesh, ...boats.meshes, ...gulls.meshes],
    update(_, t) {
      FLEET.forEach(([x, z, way], i) => {
        const s = 0.9, [a, b] = [swell.heightAt(x, z - 4, t, 5), swell.heightAt(x, z + 4, t, 5)], [c, d] = [swell.heightAt(x - 2, z, t, 5), swell.heightAt(x + 2, z, t, 5)];
        const at: V3 = [x, (a + b + c + d) / 4 - 0.22, z], turn: V3 = [((a - b) / 8) * s, way + 0.012 * Math.sin(t * 0.5 + i), ((d - c) / 4) * s + 0.022 * Math.sin(t * 1.15 + i * 2)];
        boats.place(i, at, turn);
        turned.set(...turn);
        for (const [k, p] of ([[0, 6.75, 3.6], [0, 9.9, -3.6]] as V3[]).entries()) lamps.place(i * 2 + k, spot.set(...p).applyEuler(turned).add(new three.Vector3(...at)).toArray() as V3, lamp ? [1, 1, 1] : [0, 0, 0]);
      });
      boats.commit();
      lamps.commit();
      gulls.update(t);
      sea.update({boats: []}, t);
      shadow.refresh();
    },
    dispose() { for (const part of [sky, boats, sea, gulls, lamps, shadow]) part.dispose(); },
  };
};

// ------------------------------------------------------------ 海干了以后
/** 船边迎风一侧堆起来的沙，别处是一点点起伏 */
const sandAt = (x: number, z: number) => {
  const wave = 0.16 * Math.sin(x * 0.11 + 1.3 * Math.sin(z * 0.07)) + 0.1 * Math.sin(z * 0.19 + x * 0.05 + 2), far = Math.hypot(x, z);
  const dunes = 5.5 * ease(70, 420, far) * (0.5 + 0.5 * Math.sin(x * 0.013 + 1.7 * Math.sin(z * 0.009 + 1)) * Math.sin(z * 0.017 + 0.8));
  let pile = 0;
  for (const [bx, bz, way] of FLEET) {
    const [c, s] = [Math.cos(way), Math.sin(way)], [p, q] = [(x - bx) * c - (z - bz) * s, (x - bx) * s + (z - bz) * c];                 // 换到船自己的横竖
    const along = clamp01(1 - (Math.abs(q) / (LONG * 0.56)) ** 3), across = p + 1.2 + 0.5 * Math.sin(q * 0.55);
    pile = Math.max(pile, along * (1.35 * Math.exp(-((across / 2.5) ** 2)) + 0.5 * Math.exp(-(((p - 3.4) / 1.6) ** 2))));
  }
  return GROUND + wave * (1 - 0.6 * Math.min(1, pile)) + dunes + pile;
};
function createSeabed(stage: Stage) {
  const {three} = stage, geometry = new three.PlaneGeometry(2, 2, 260, 260).rotateX(-Math.PI / 2), spots = geometry.attributes.position!;
  for (let i = 0; i < spots.count; i += 1) {
    const [x, z] = [spots.getX(i), spots.getZ(i)].map(v => Math.sign(v) * (26 * Math.abs(v) + 1400 * Math.abs(v) ** 5)) as [number, number];   // 近处密、远处疏
    spots.setXYZ(i, x, sandAt(x, z), z);
  }
  geometry.computeVertexNormals();
  return createSolids(stage, {
    geometry, color: hex('#8f7a5c'), roughness: 0.95,
    declare: /* glsl */ `
      /** 龟裂：离最近的裂缝多远，和这一块自己的随机数 */
      vec3 cracked(vec2 p){
        vec2 g = floor(p), f = fract(p), best, own; float d = 9., e = 9., id = 0.;
        for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) { vec2 o = vec2(i, j), r = dice(vec3(g + o, 4.)).xy, q = o + .15 + .7*r - f; float l = dot(q, q); if (l < d) { d = l; best = q; own = o; id = r.x; } }
        for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) { vec2 o = own + vec2(i, j), q = o + .15 + .7*dice(vec3(g + o, 4.)).xy - f; if (dot(q - best, q - best) > 1e-4) e = min(e, dot(.5*(q + best), normalize(q - best))); }
        return vec3(e, id, 0.);
      }`,
    surface: /* glsl */ `{
      vec2 p = vWorld.xz; vec3 at = vWorld; float foot = max(length(dFdx(at)), length(dFdy(at)));
      vec4 big = noiseOn(at*.021, vec3(0., 1., 0.)), mid = noiseOn(at*.13, vec3(0., 1., 0.)), fine = noiseOn(at*.9, vec3(0., 1., 0.)), grit = noiseOn(at*6., vec3(0., 1., 0.));
      float high = vWorld.y - (${GROUND.toFixed(2)}), sand = smoothstep(.12, .5, high + .75*(mid.g - .42) + .5*(big.r - .5));                // 高的地方是沙，低的地方是干泥
      vec3 mud = mix(vec3(.155, .118, .083), vec3(.235, .19, .145), mid.r), dry = mix(vec3(.30, .198, .105), vec3(.40, .28, .16), fine.r*.5 + mid.b*.5);
      // 干泥：大块套小块，边上翘起来
      vec3 a = vec3(1., .5, 0.), b = a; float see = fadeDetail(p*1.6);
      if (sand < .99 && see > .01) { a = cracked((p + (mid.rg - .5)*1.6)*1.05); b = cracked((p + (fine.rg - .5)*.4)*3.3); }   // 远处、沙底下看不见，不用算
      float gap = max(1. - smoothstep(.02, .055 + foot, a.x), .55*(1. - smoothstep(.02, .07 + foot*3., b.x)))*see;
      mud *= .86 + .3*a.y; mud *= 1. - .72*gap;
      float salt = smoothstep(.52, .74, big.g*.45 + mid.a*.35 + fine.g*.2); mud = mix(mud, vec3(.36, .335, .295), .7*salt*(1. - gap));                 // 盐霜
      // 沙：风吹出来的细纹，和贴着地跑的沙流
      float ripple = sin(dot(p, vec2(1.6, 5.2))*2.1 + 5.*mid.g + 3.*fine.a);
      vec2 blow = p*vec2(.05, .34) - vec2(uTime*.62, 0.); float run = smoothstep(.5, .82, texture2D(uNoise, mat2(.96, .28, -.28, .96)*blow).g*.62 + texture2D(uNoise, blow*2.7 + .3).r*.38);
      albedo = mix(mud, dry*(.93 + .1*ripple*fadeDetail(p*3.)), sand);
      albedo = mix(albedo, vec3(.50, .375, .24), .6*run*(1. - smoothstep(120., 400., length(p))));
      albedo *= .84 + .32*grit.b;
      n = mix(n, bumped(bumped(n, at*.9, .05, vec3(0., 1., 0.)), at*6., .006, vec3(0., 1., 0.)), .9);
      n = leaned(n, at, sand*fadeDetail(p*3.)*.055*cos(dot(p, vec2(1.6, 5.2))*2.1 + 5.*mid.g + 3.*fine.a)*vec3(1.6, 0., 5.2)*.35);
    }`,
  });
}
const stranded: Scene['build'] = stage => {
  const {three} = stage, random = seededRandom(stage.seed + 11), sky = createSky(three, stage.noise, stage.air), ground = createSeabed(stage);
  const boats = createTrawler(stage, {count: FLEET.length, paint: hex('#23424f'), old: 1});
  FLEET.forEach(([x, z, way], i) => { const {down, pitch, roll} = LIES[i]!; boats.place(i, [x, GROUND + 2.1 - down, z], [pitch, way, roll]); });
  // 贝壳和碎石；耐旱的灌木，一丛丛的细枝
  const shells = createSolids(stage, {geometry: new three.SphereGeometry(1, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), count: 1500, color: hex('#cfc6b4'), roughness: 0.8, surface: 'albedo *= .35 + .75*vPick.x; albedo = mix(albedo, vec3(.2, .15, .1), step(.7, vPick.y));'});
  for (let i = 0; i < 1500; i += 1) { const [a, far, s] = [random() * 6.283, 2.5 + 38 * random() ** 1.5, 0.018 + 0.05 * random() ** 3], [x, z] = [Math.cos(a) * far - 6, Math.sin(a) * far - 6]; shells.place(i, [x, sandAt(x, z) - 0.004, z], [s, s * 0.5, s * (0.6 + 0.5 * random())], [0.3 * random(), random() * 6, 0.3 * random()]); }
  const twig = new three.CylinderGeometry(0.004, 0.011, 1, 5, 1).translate(0, 0.5, 0), bushes = Array.from({length: 34}, () => { const [a, far] = [random() * 6.283, 9 + 60 * random()]; return [Math.cos(a) * far, Math.sin(a) * far, 0.45 + 0.7 * random()] as const; });
  const shrubs = createSolids(stage, {geometry: twig, count: bushes.length * 60, color: hex('#6f6248'), roughness: 0.95, surface: 'albedo = mix(albedo, vec3(.23, .25, .13), smoothstep(.45, 1., vLocal.y)*vPick.x); albedo *= .7 + .6*vPick.y;'});
  bushes.forEach(([x, z, s], i) => { for (let k = 0; k < 60; k += 1) { const [a, lean, long] = [random() * 6.283, 0.15 + 1.05 * random(), s * (0.4 + 0.6 * random())], r = s * 0.12 * random(); shrubs.place(i * 60 + k, [x + Math.cos(a) * r, sandAt(x, z) - 0.02, z + Math.sin(a) * r], [2.2, long, 2.2], [Math.sin(a) * lean, 0, -Math.cos(a) * lean]); } });
  for (const one of [boats, shells, shrubs]) one.commit();
  const casters = [...boats.solids, shrubs, ground], shadow = createShadow(stage, casters, {center: [0, 1, 0], reach: 19, size: 2048, soft: 0.014});
  shadow.cover(ground, shells, shrubs, ...boats.solids);
  return {
    objects: [shadow.mesh, sky.mesh, ground.mesh, shells.mesh, shrubs.mesh, ...boats.meshes],
    update() { shadow.refresh(); },
    dispose() { for (const part of [sky, ground, boats, shells, shrubs, shadow]) part.dispose(); },
  };
};

// ------------------------------------------------------------ 三个年代
const base: Grade = {...studio, contrast: 1.12, bloomFrom: 1.6, bloom: 0.22, vignette: 0.22, contact: 0.7, grain: 0.014};
const sea = scene({
  beats: [{id: 'sea', seconds: SEA, label: '海还在，渔船停在浪上'}],
  light: {...hourLight(7.9, -158), bounce: [0.1, 0.2, 0.24]}, grade: {...base, saturation: 1.05}, build: afloat(hex('#143c52'), hex('#d8d2c2'), 0, [0.004, 0.05, 0.066]),
  sound: {spaces: [{from: ['sea', 0], kind: 'field'}], layers: [{kind: 'sea', from: ['sea', 0], to: ['dry', 0.12], gain: [0.9, 0.3]}, {kind: 'breeze', from: ['sea', 0], to: ['dry', 0.2], gain: [0.4, 0.3]}], hits: [{kind: 'creak', at: ['sea', 0.3], gain: 0.22, size: 3}]},
});
const dry = scene({
  beats: [{id: 'dry', seconds: DRY, label: '海没了，船躺在沙地上'}],
  light: {...hourLight(15.4, -112), sunColor: [2.75, 2.15, 1.42], zenith: [0.1, 0.16, 0.29], horizon: [0.66, 0.6, 0.5], bounce: [0.44, 0.33, 0.21], air: {haze: 1 / 620, thick: 90, veil: 0.35}}, grade: {...base, saturation: 0.98}, build: stranded,
  sound: {layers: [{kind: 'breeze', from: ['dry', -0.1], to: ['back', 0.35], gain: [0.42, 0.3]}, {kind: 'wind', from: ['dry', -0.1], to: ['back', 0.4], gain: [0.26, 0.08]}], sprinkles: [{kind: 'sand', from: ['dry', -0.02], to: ['back', 0.1], perSecond: 13, gain: 0.3}], hits: [{kind: 'creak', at: ['dry', 0.42], gain: 0.5, size: 8}]},
});
const back = scene({
  beats: [{id: 'back', seconds: BACK, label: '水又到了船边'}],
  light: {...hourLight(17.9, -96), bounce: [0.2, 0.14, 0.12]}, grade: {...base, exposure: 1.1, saturation: 1.04}, build: afloat(hex('#b9ae94'), hex('#6b331a'), 1, [0.006, 0.034, 0.05]),
  sound: {layers: [{kind: 'sea', from: ['back', -0.4], to: ['back', 1], gain: [0.12, 1.5]}], pads: [{from: ['back', -0.35], to: ['back', 1], notes: [146.8, 220, 293.7, 370], gain: 0.7}]},
});

export const world = createFilm({
  title: '海的另一面', description: '同一条渔船，同一个机位：海在的时候，海干了以后，水又回来的时候。',
  air: {haze: 1 / 2600, veil: 0.8, disc: 1, stars: 0, thick: 400},
  sound: {pads: [{from: ['sea', 0], to: ['back', 0.4], notes: [73.4, 110, 164.8], gain: 0.4}]},
  scenes: [
    {scene: sea},
    {scene: dry, enter: {flip: 'left', takes: 1.9}},                                                  // 整块翻过去
    {scene: back, enter: {flip: {split: true, from: [0, 0.6]}}},                                      // 翻牌屏：从船头那边一格格翻回来
  ],
});
