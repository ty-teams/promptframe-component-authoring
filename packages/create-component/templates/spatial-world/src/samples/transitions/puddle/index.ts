/**
 * 转着穿进下一幕：雨后没人的老巷子，地上一洼水。一滴水落下去，圈走到哪，水里就换成从前的灯会；镜头扎向水面，边扎边翻个身，倒着的那条街正好成了正的。
 *
 * 什么题目用它：同一处地方的从前和现在、表面和底下、两个颠倒的世界。水洼、井、瞳孔、镜子里的倒像都行；没有一个倒过来的由头，别转。
 * 水里本来就是倒的，所以翻身有理由：只要落地是正的，观众不会晕，只会觉得“原来它一直在下面”。
 * 亮点各管各的，只要其中一样就拿那一段：
 *   转着穿过去     文件末尾幕表里的 {through: POND, spin: 180}，换成自己的两幕就能用
 *   门是一面水     POND 里的 ripples：里头的画面顺着波纹晃
 *   圈走到哪露到哪  water.ts 的 mirror
 *   两边的街       lane.ts；水洼、石板、水滴在 water.ts
 */
import {createActing, createCrowd, type Acting, type ActorKey, type ActorLook} from '../../../stage/actor';
import {grades} from '../../../stage/cinema';
import {person} from '../../../stage/figure';
import {createFloor} from '../../../stage/floor';
import type {Frame} from '../../../stage/frame';
import {ease, hex, seededRandom, type V3} from '../../../stage/maths';
import type {Ripple} from '../../../stage/road';
import {createFilm, type Gate, type Scene} from '../../../stage/scenes';
import {createSky} from '../../../stage/sky';
import {createShadow, createSolids} from '../../../stage/solids';
import {createRig, sunAt} from '../../../stage/timeline';
import type {Lamp, Light, Path, Stage} from '../../../stage/types';
import {createGateTower, createLane, FESTIVE, LANTERNS_GLSL, ROW, SIDE} from './lane';
import {createPool} from './water';

const upright = (rig: ReturnType<typeof createRig>) => (t: number) => ({...rig(t), up: [0, 1, 0] as V3});
const SECONDS = {now: 3.6, then: 8}, TOWER: V3 = [0, 0, -52];
/** 水滴：第一滴砸在正中偏一点，后面两滴在边上补两圈 */
const DROPS: {at: [number, number]; t: number}[] = [{at: [0.08, 0.04], t: 0.8}, {at: [-0.36, -0.16], t: 1.75}, {at: [0.4, 0.2], t: 2.3}];
const ripples = (t: number): Ripple[] => DROPS.filter(({t: hit}) => t >= hit).map(({at: [x, z], t: hit}) => [(2 * x) / HIGH, (-2 * z) / HIGH, t - hit, 1]);
/** 那洼水就是门：平躺着，里头那条街是它的倒影，所以脸朝下。门比水洼大一圈，镜头贴上去时水漫开，正好盖满画面 */
const HIGH = 1.8, POND: Gate = {at: [0, 0, 0], face: [0, 1, 0], up: [0, 0, -1], wide: 1.5, high: HIGH, clear: 0, drawn: true, ripples, to: {at: [0, 0, 0], face: [0, -1, 0], up: [0, 0, -1], high: HIGH}};

// ---------------------------------------------------------------- 现在：雨刚停，灰蒙蒙的
const GREY: Light = {sun: sunAt(58, 150), sunColor: [0.62, 0.68, 0.74], zenith: [0.22, 0.26, 0.3], horizon: [0.42, 0.46, 0.48], glow: [0, 0, 0], fog: 0.02, bounce: [0.12, 0.13, 0.12]};
export const nowScene = (tall: boolean): Scene => ({
  beats: [{id: 'now', seconds: SECONDS.now, label: '雨后的巷子，一滴水落进水洼'}],
  createPath: timeline => ({
    cameraAt: upright(createRig(timeline, tall ? [
      {beat: 'now', at: 0, eye: [-0.3, 1.5, 3.6], look: [0, 1.0, -3], fov: 58}, {beat: 'now', at: 0.46, eye: [-0.06, 1.3, 2.6], look: [0, 0.24, -1.2], fov: 56}, {beat: 'now', at: 1, eye: [0, 2.2, 2.1], look: [0, 0, -0.05], fov: 56},
    ] : [
      {beat: 'now', at: 0, eye: [-0.42, 1.3, 3.4], look: [0.05, 0.72, -2.8], fov: 46}, {beat: 'now', at: 0.46, eye: [-0.12, 1.14, 2.35], look: [0, 0.14, -0.9], fov: 45}, {beat: 'now', at: 1, eye: [0, 1.95, 1.95], look: [0, 0, -0.05], fov: 45},
    ])),
    lightAt: () => GREY,
  }),
  build(stage) {
    const {three} = stage, sky = createSky(three, stage.noise, stage.air), lane = createLane(stage, {night: false, mirror: false}), tower = createGateTower(stage, {night: false, at: TOWER}), pool = createPool(stage, DROPS, POND), drips = createDrips(stage), relic = createRelic(stage);
    const solids = [...lane.solids, ...tower, ...pool.solids, ...relic.solids, drips.solid];
    const shadow = createShadow(stage, [...lane.casters, ...pool.casters], {center: [0, 1.5, -3], reach: 9, size: 2048, soft: 0.16});
    shadow.cover(...lane.solids, ...pool.solids, pool.water);
    return {
      objects: [shadow.mesh, sky.mesh, pool.water.mesh, ...solids.map(one => one.mesh)],
      resize: pool.water.setSize,
      update(_, t) {
        const [{at: from, t: hit}] = DROPS as [(typeof DROPS)[number]], s = t - hit;
        pool.update(t, {from, open: s < 0 ? 0 : 0.5 * s + 0.42 * s * s, full: ease(SECONDS.now - 0.2, SECONDS.now - 0.03, t)});
        drips.update(t);
        relic.update(t);
        shadow.refresh();
      },
      dispose() { for (const one of [sky, pool, shadow, drips.solid, ...relic.solids, ...lane.solids, ...tower]) one.dispose(); },
    };
  },
  grade: {...grades.sea, exposure: 1.1, contrast: 0.98, saturation: 0.86, bloom: 0.2, bloomFrom: 1.1, contact: 0.9, shutter: 0.42, grain: 0.012},
  air: {haze: 0.02, veil: 0.5, disc: 0, stars: 0},
});
/** 灯笼的绸面：一圈竖骨，骨和骨之间往里收一点 */
const RIBS = 20;
function globe(three: Stage['three'], around: number, down: number) {
  const ball = new three.SphereGeometry(1, around, down, 0, Math.PI * 2, 0.42, Math.PI - 0.84), p = ball.getAttribute('position');
  for (let i = 0; i < p.count; i += 1) { const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)], k = 1 - 0.04 * (1 - Math.abs(Math.cos((Math.atan2(z, x) * RIBS) / 2)) ** 0.7); p.setXYZ(i, x * k, y * 0.9, z * k); }
  ball.computeVertexNormals();
  return ball;
}
const lathe = (three: Stage['three'], points: [number, number][], sides: number) => new three.LatheGeometry(points.map(p => new three.Vector2(...p)), sides);
/** 当年剩下的一盏：褪了色、破了洞，还挂在老地方，被风吹得慢慢转 */
function createRelic(stage: Stage) {
  const {three} = stage, size = 0.25, at: V3 = [0.82, 2.72, ROW.from - 2 * ROW.step], hang = ROW.high + 0.1 - at[1];
  const silk = createSolids(stage, {
    geometry: globe(three, 120, 40), thin: true, color: hex('#7d5247'), roughness: 0.9, through: [0.16, 0.09, 0.07],
    surface: `{ vec4 g = ownNoise(.9), f = ownNoise(3.4); float a = atan(vLocal.z, vLocal.x)*${RIBS}./2., rib = smoothstep(.1, .02, abs(cos(a))*.5); if (g.r + .22*f.g + .1*vLocal.y > .74 && rib < .5) discard; albedo *= mix(vec3(1.), vec3(1.5, 1.45, 1.35), smoothstep(.3, .7, g.g))*(.55 + .7*f.b)*(1. - .5*rib); }`,
  });
  const caps = createSolids(stage, {geometry: lathe(three, [[0, 0.78], [0.36, 0.78], [0.41, 0.82], [0.41, 0.93], [0.34, 0.97], [0.05, 0.97], [0.02, 1], [0.02, hang / size], [0, hang / size]], 36), color: hex('#4e4334'), roughness: 0.7});
  const rope = createSolids(stage, {geometry: new three.TubeGeometry(new three.CatmullRomCurve3(Array.from({length: 13}, (_, i) => { const x = (i / 12 - 0.5) * 2 * (SIDE - 0.06); return new three.Vector3(x, ROW.high + 0.06 + 0.1 * x * x, at[2]); })), 60, 0.009, 8), color: hex('#3b332b'), roughness: 0.95});
  rope.commit();
  return {solids: [silk, caps, rope], update(t: number) {
    const [a, b] = [0.07 * Math.sin(t * 1.5), 0.05 * Math.sin(t * 1.15 + 1)], spot: V3 = [at[0] + hang * b, at[1], at[2] - hang * a];      // 从绳上那一点晃
    for (const one of [silk, caps]) { one.place(0, spot, [size, size, size], [a, 0.5 + 0.25 * Math.sin(t * 0.7), b]); one.commit(); }
  }};
}
/** 檐口滴水：两边瓦当上断断续续往下掉 */
function createDrips(stage: Stage) {
  const {three} = stage, random = seededRandom(stage.seed + 31), many = 90;
  const seeds = Array.from({length: many}, (_, i) => ({x: (i % 2 ? 1 : -1) * (SIDE - (i % 3 ? 1.0 : 1.18)), z: 4 - random() * 22, top: i % 3 ? 3.1 : 5.4, wait: 0.9 + random() * 1.6, late: random() * 3}));
  const solid = createSolids(stage, {geometry: new three.SphereGeometry(1, 12, 10), count: many, color: hex('#aebabf'), roughness: 0.1, detail: 0, surface: 'glow = vec3(.32, .36, .39);'});
  return {solid, update(t: number) {
    seeds.forEach(({x, z, top, wait, late}, i) => { const s = (t + late) % wait, y = top - 4.9 * s * s; solid.place(i, y > 0 ? [x, y, z] : [0, -9, 0], [0.005, 0.006 + 0.012 * s, 0.005]); });
    solid.commit();
  }};
}

// ---------------------------------------------------------------- 从前：满街的灯
const NIGHT: Light = {sun: sunAt(27, 8), sunColor: [0.36, 0.48, 0.78], zenith: [0.008, 0.014, 0.036], horizon: [0.07, 0.045, 0.045], glow: [0.05, 0.03, 0.02], fog: 0.012, bounce: [0.14, 0.07, 0.03]};
const LAMPS: Lamp[] = [
  {at: [0, 4.1, -5.8], color: [1, 0.5, 0.2], power: 9, size: 1.1}, {at: [0, 4.1, -15.9], color: [1, 0.5, 0.2], power: 12, size: 1.1},
  {at: [0, 4.1, 1], color: [1, 0.5, 0.2], power: 7, size: 1.1}, {at: [0, 4.4, -29], color: [1, 0.5, 0.2], power: 20, size: 1.4},
];
const gown = (who: Parameters<typeof person>[0], top: string, more: Parameters<typeof person>[1] = {}, long = true): ActorLook => {
  const look = person(who, {top, height: 1.74, ...more}), {top: cloth} = look;
  return {...look, ...(long ? {outfit: 'coat' as const} : {}), top: {...cloth, uniforms: {...cloth?.uniforms, ...FESTIVE}, declare: `${cloth?.declare ?? ''}${LANTERNS_GLSL}`, surface: `${cloth?.surface ?? ''} glow += albedo*lanterns(vWorld, n);`}};
};
/** 逛灯会的人：谁、从哪走到哪（横、纵，米）、几秒前出发 */
const PEOPLE: {look: ActorLook; from: [number, number]; to: [number, number]; late: number}[] = [
  {look: gown('man', '#52709c'), from: [-1.15, -4.6], to: [-1.3, -12], late: 0}, {look: gown('woman', '#c04a40', {pants: '#2e2430'}), from: [-0.45, -4.9], to: [-0.6, -12.2], late: 0.2},
  {look: gown('child', '#c07a2a', {}, false), from: [0.75, -6.2], to: [0.5, -13.5], late: 0.1}, {look: gown('uncle', '#7d7660'), from: [1.3, -6.4], to: [1.15, -13], late: 0.3},
  {look: gown('elder', '#8b8478', {grey: 0.9}), from: [1.5, -11.5], to: [1.35, -5.5], late: 0.1}, {look: gown('woman', '#4f938d'), from: [0.35, -15], to: [0.55, -7.5], late: 0.4},
  {look: gown('man', '#9a5240'), from: [-1.4, -16], to: [-1.25, -9.2], late: 0}, {look: gown('man', '#4a5068'), from: [-0.4, -9.6], to: [-0.5, -17], late: 0.5},
  {look: gown('uncle', '#a27f55'), from: [1.2, -18], to: [1.0, -11], late: 0.2}, {look: gown('woman', '#a4553a'), from: [-0.2, -20], to: [-0.1, -12.6], late: 0.6},
  {look: gown('child', '#7a3b52', {}, false), from: [-0.9, -13.6], to: [-1.1, -20], late: 0.2}, {look: gown('man', '#688878'), from: [0.7, -11.4], to: [0.8, -19], late: 0},
  {look: gown('man', '#5d76aa'), from: [1.45, -23], to: [1.3, -16], late: 0.3}, {look: gown('woman', '#b0505f'), from: [-1.3, -24], to: [-1.2, -17], late: 0.1},
  {look: gown('uncle', '#5e5656'), from: [0.1, -17.4], to: [0.2, -25], late: 0.4}, {look: gown('elder', '#94805f'), from: [-0.7, -27], to: [-0.6, -20], late: 0.2},
];
const cast = (from: [number, number], to: [number, number], late: number): ActorKey[] => {
  const ahead: V3 = [to[0], 2.6, to[1] + Math.sign(to[1] - from[1]) * 12];
  return [{beat: 'now', at: 0, go: [from[0], 0, from[1]], turn: ahead, look: ahead}, {beat: 'now', at: 0, later: 0.4 + late, go: [to[0], 0, to[1]], takes: 11}, {beat: 'then', at: 0.2 + 0.4 * late, look: [to[0] * 1.6, 3.1, (from[1] + to[1]) / 2 + Math.sign(to[1] - from[1]) * 5]}, {beat: 'then', at: 0.62 + 0.3 * late, look: ahead}];
};
type Fair = Path & {crowd: Acting[]};
export const thenScene = (tall: boolean): Scene<Omit<Fair, 'timeline'>> => ({
  beats: [{id: 'then', seconds: SECONDS.then, label: '水面底下是从前的灯会'}],
  createPath: timeline => ({
    crowd: PEOPLE.map(({look, from, to, late}) => createActing(timeline, look, cast(from, to, late))),
    cameraAt: upright(createRig(timeline, tall ? [
      {beat: 'then', at: 0, eye: [0.35, 2.3, 0.8], look: [0, 3.9, -14], fov: 64}, {beat: 'then', at: 0.36, eye: [0.15, 2.6, -2.6], look: [0, 4.1, -19], fov: 60}, {beat: 'then', at: 0.7, eye: [-0.1, 5.3, -5.0], look: [0, 5.4, -26], fov: 58}, {beat: 'then', at: 1, eye: [-0.15, 6.0, -6.7], look: [0, 7.0, -34], fov: 54},
    ] : [
      {beat: 'then', at: 0, eye: [0.5, 2.2, 0.8], look: [0, 3.5, -14], fov: 54}, {beat: 'then', at: 0.36, eye: [0.2, 2.55, -2.6], look: [0, 3.9, -19], fov: 50}, {beat: 'then', at: 0.7, eye: [-0.1, 5.2, -5.0], look: [0, 5.0, -26], fov: 47}, {beat: 'then', at: 1, eye: [-0.15, 5.75, -6.7], look: [0, 6.1, -34], fov: 43},
    ])),
    lightAt: () => NIGHT, lampsAt: () => LAMPS,
  }),
  build(stage) {
    const {three} = stage, sky = createSky(three, stage.noise, stage.air), lane = createLane(stage, {night: true, mirror: true}), tower = createGateTower(stage, {night: true, at: TOWER}), lanterns = createLanterns(stage);
    const crowd = createCrowd(stage, PEOPLE.map(one => one.look));
    // 湿石板：灯在上面拖成一条一条的
    const floor = createFloor(stage, {
      color: hex('#5c564e'), wet: 0.7, rough: 0.3, uniforms: lane.festive, declare: LANTERNS_GLSL,
      surface: /* glsl */ `{
        float row = floor(p.y/.42), shift = .37*mod(row, 2.) + .21*sin(row*2.3); vec2 q = vec2((p.x + shift)/.86, p.y/.42), f = fract(q), e = min(f, 1. - f)*vec2(.86, .42); vec3 pick = dice(floor(q));
        float gap = smoothstep(.016, .004, min(e.x, e.y))*fadeDetail(q);
        albedo *= (.7 + .5*pick.x)*(.65 + .5*grain.r)*(1. - .75*gap); albedo = mix(albedo, vec3(.03, .028, .024), gap*.6);
        float damp = smoothstep(.34, .62, grain.r*.6 + .4*pick.y); wet = mix(.35, .95, damp)*(1. - .6*gap); rough = mix(.55, .14, damp) + .2*(fine.g - .5) + (pick.z - .5)*.1;
        glow += albedo*lanterns(vWorld, vec3(0., 1., 0.));
      }`,
    });
    const solids = [...lane.solids, ...tower, ...lanterns.solids];
    return {
      objects: [sky.mesh, floor.mesh, ...crowd.groups, ...solids.map(one => one.mesh)],
      resize: floor.setSize,
      update(path, t) {
        const pose = path.cameraAt(t);
        floor.mesh.visible = pose.eye[1] > 0.02;                                          // 从水里往上钻的那几帧，人在地底下，地面别挡着
        crowd.pose(path.crowd, t, pose);
        lanterns.update(t);
      },
      dispose() { for (const one of [sky, floor, crowd, ...solids]) one.dispose(); },
    };
  },
  grade: {...grades.night, exposure: 1.05, bloom: 0.55, bloomFrom: 1.15, vignette: 0.24, contact: 0.8, shutter: 0.42},
  air: {haze: 0.012, veil: 0.3, disc: 1, stars: 0.5},
});

/** 灯笼：一排排拉在街上的，和放上天的孔明灯 */
function createLanterns(stage: Stage) {
  const {three} = stage, random = seededRandom(stage.seed + 7);
  /** 绳子往下坠，两头拴在楼上的柱子上 */
  const sagAt = (x: number) => 0.06 + 0.1 * x * x;
  const list = Array.from({length: ROW.count}, (_, row) => Array.from({length: ROW.across}, (_, k) => {
    const x = (k / (ROW.across - 1) - 0.5) * 3.5, size = 0.17 + 0.05 * random() + (k === 3 ? 0.05 : 0);
    return {x, y: ROW.high + sagAt(x) - 1.86 * size, z: ROW.from - row * ROW.step, row, size, sway: random() * 6, tint: random()};
  })).flat();
  const near = list.filter(({z}) => z > -13), far = list.filter(({z}) => z <= -13);
  const silk = {
    thin: true, color: hex('#8c1c08'), roughness: 0.6,
    surface: /* glsl */ `{
      vec3 view = normalize(cameraPosition - vWorld); float face = abs(dot(n, view)), a = atan(vLocal.z, vLocal.x)*${RIBS}./2.;
      float rib = smoothstep(.1, .02, abs(cos(a))*.5)*fadeDetail(vec2(a*.4)), weave = .88 + .24*ownNoise(3.).b, core = exp(-pow(vLocal.y + .12, 2.)*2.2);
      vec3 rim = mix(vec3(.5, .026, .005), vec3(.8, .24, .035), step(.8, vPick.x)), heart = mix(vec3(2., .36, .04), vec3(2.2, .95, .22), step(.8, vPick.x));
      glow = mix(rim, heart, pow(face, 1.7)*(.4 + .6*core))*weave*(1. - .5*rib)*(.8 + .4*vPick.y)*(1. + .05*sin(uTime*7. + vPick.z*40.));
    }`,
  };
  const balls = createSolids(stage, {...silk, geometry: globe(three, 120, 40), count: near.length, pick: i => [near[i]!.tint, random(), random(), random()]});
  const small = createSolids(stage, {...silk, geometry: globe(three, 40, 16), count: far.length, pick: i => [far[i]!.tint, random(), random(), random()]});
  // 上下两个铜箍、提绳、穗子，并成一件
  const brass = createSolids(stage, {geometry: lathe(three, [[0, 0.78], [0.36, 0.78], [0.41, 0.82], [0.41, 0.93], [0.34, 0.97], [0.05, 0.97], [0.018, 1], [0.018, 1.9], [0, 1.9]], 36), count: list.length, color: hex('#b98432'), roughness: 0.35, metal: 0.8, surface: 'glow += vec3(.35, .12, .03);'});
  const tassel = createSolids(stage, {geometry: lathe(three, [[0.36, -0.79], [0.41, -0.83], [0.41, -0.93], [0.34, -0.97], [0.03, -0.97], [0.02, -1.14], [0.09, -1.18], [0.09, -1.3], [0.05, -1.36], [0.1, -1.5], [0.13, -2.2], [0, -2.2]], 36), count: list.length, color: hex('#b3200e'), roughness: 0.85, surface: '{ float a = atan(vLocal.z, vLocal.x), low = step(vLocal.y, -1.36); albedo *= mix(1., .35 + .9*abs(sin(a*17. + sin(vLocal.y*5.)*.6)), low); albedo = mix(vec3(.45, .27, .08), albedo, low); glow += mix(vec3(.4, .14, .03), vec3(.12, .012, .004), low); }'});
  const rope = createSolids(stage, {geometry: new three.TubeGeometry(new three.CatmullRomCurve3(Array.from({length: 13}, (_, i) => { const x = (i / 12 - 0.5) * 2 * (SIDE - 0.06); return new three.Vector3(x, sagAt(x), 0); })), 60, 0.009, 8), count: ROW.count, color: hex('#3a2416'), roughness: 0.9});
  for (let row = 0; row < ROW.count; row += 1) rope.place(row, [0, ROW.high, ROW.from - row * ROW.step]);
  rope.commit();
  // 孔明灯：从城楼后面一盏盏升上去，头顶上也飘着几盏，水里照得见
  const sky = Array.from({length: 64}, (_, i) => i < 46 ? {x: (random() - 0.5) * 46, z: -62 - random() * 60, y: 6 + random() * 40, up: 0.7 + random() * 0.7, size: 0.55 + random() * 0.35, sway: random() * 6}
    : {x: (random() - 0.5) * 9, z: 5 - random() * 19, y: 14 + random() * 26, up: 0.8 + random() * 0.5, size: 0.42 + random() * 0.2, sway: random() * 6});
  const kites = createSolids(stage, {geometry: lathe(three, [[0.62, -0.9], [0.86, -0.2], [0.95, 0.3], [0.8, 0.72], [0.4, 0.96], [0, 1]], 28), count: sky.length, thin: true, color: hex('#c88a4a'), roughness: 0.9, surface: 'glow = gl_FrontFacing ? mix(vec3(2.6, 1.05, .26), vec3(.9, .24, .04), smoothstep(-.9, .8, vLocal.y)) : vec3(2.8, 1.3, .36);'});
  return {
    solids: [balls, small, brass, tassel, rope, kites],
    update(t: number) {
      const hang = (one: (typeof list)[number], put: (at: V3, scale: V3, turn: V3) => void) => put([one.x, one.y, one.z], [one.size, one.size, one.size], [0.03 * Math.sin(t * 1.3 + one.sway), one.sway, 0.03 * Math.sin(t * 1.1 + one.sway * 2)]);
      near.forEach((one, i) => hang(one, (at, scale, turn) => balls.place(i, at, scale, turn)));
      far.forEach((one, i) => hang(one, (at, scale, turn) => small.place(i, at, scale, turn)));
      list.forEach((one, i) => hang(one, (at, scale, turn) => { brass.place(i, at, scale, turn); tassel.place(i, at, scale, turn); }));
      sky.forEach(({x, y, z, up, size, sway}, i) => kites.place(i, [x + 0.8 * Math.sin(t * 0.3 + sway), y + up * t, z], [size, size * 1.25, size], [0.06 * Math.sin(t * 0.7 + sway), sway, 0]));
      for (const one of [balls, small, brass, tassel, kites]) one.commit();
    },
  };
}

export const puddle = (frame?: Frame) => createFilm({
  title: '水洼里的灯会', description: '一滴水落进老巷子的水洼，镜头翻着身扎进去，倒影里从前的灯会成了真的。',
  ...(frame ? {frame} : {}), fonts: ['title.woff2'],
  scenes: [{scene: nowScene(Boolean(frame))}, {scene: thenScene(Boolean(frame)), enter: {through: POND, spin: 180, takes: 3}}],
  sound: {
    spaces: [{from: ['now', 0], kind: 'field'}, {from: ['then', 0, 0.02], kind: 'under'}, {from: ['then', 0, 0.42], kind: 'hall'}],
    layers: [{kind: 'air', from: ['now', 0], to: ['now', 1], gain: 0.5}, {kind: 'wind', from: ['now', 0.1], to: ['then', 0.12], gain: [0.1, 0.7]}, {kind: 'hum', from: ['then', 0.05], to: ['then', 1], gain: [0.1, 0.3]}],
    hits: [
      ...DROPS.map(({t}, i) => ({kind: 'drop' as const, at: ['now', 0, t] as const, gain: [0.95, 0.5, 0.4][i]!})),
      {kind: 'glass', at: ['now', 0, DROPS[0]!.t + 0.12], gain: 0.22}, {kind: 'riser', at: ['then', 0, -0.05], gain: 0.4}, {kind: 'whoosh', at: ['then', 0, -0.3], gain: 0.9}, {kind: 'splash', at: ['then', 0, 0.36], gain: 0.7}, {kind: 'chime', at: ['then', 0, 0.6], gain: 0.4},
    ],
    sprinkles: [{kind: 'sparkle', from: ['then', 0.08], to: ['then', 0.9], perSecond: 3, gain: 0.12}],
    pads: [{from: ['then', 0.03], to: ['then', 1], notes: [146.8, 220, 293.7, 440], gain: 0.5}],
  },
});
export const world = puddle();
