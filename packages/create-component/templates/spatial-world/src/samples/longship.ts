/**
 * 长船，10 秒一个镜头：空海，落日，远处一点帆；镜头贴着水慢慢往前靠，一条长船从右边进来，船头遮过太阳，最后整面帆罩住太阳，红白条从背后透亮。一个单位一米。
 * 光和云：太阳只比海平面高三度，clouds 写 2.4 就压成一层，只有朝太阳那头的底边亮；帆是 thin 加 through，背着太阳透出条纹。
 * 先定 MEET 那一刻船在哪，再倒推机位：眼睛、帆、太阳在一条线上。
 */
import {cinema, grades} from '../stage/cinema';
import {clamp01, ease, hex, mix, type V3} from '../stage/maths';
import {createPage} from '../stage/page';
import {createSea, createSwell} from '../stage/sea';
import {createShadow, createSolids} from '../stage/solids';
import {createSky} from '../stage/sky';
import {createText} from '../stage/text';
import type {CameraPose, Light, Path, Stage, World} from '../stage/types';
import {createWorkshop, skins} from '../stage/workshop';

const unit = (v: V3): V3 => { const far = Math.hypot(...v); return [v[0] / far, v[1] / far, v[2] / far]; };
const light: Light = {
  sun: unit([-0.195, 0.056, -1]), sunColor: [1.7, 1.14, 0.62], zenith: [0.045, 0.1, 0.15], horizon: [0.07, 0.102, 0.122], glow: [1.15, 0.68, 0.27], shade: [0.016, 0.028, 0.042], fog: 0,
};

const SHIP = {length: 21, beam: 4.7, entry: 0.5}, SPEED = 3.9, MEET = 9, LONG = 10.4, COURSE = (-72 * Math.PI) / 180;
const swell = createSwell({height: 2.1, from: 150});
const boat = (t: number): [number, number] => [Math.sin(COURSE) * SPEED * t, -Math.cos(COURSE) * SPEED * t];
/** 后面远远跟着的两条 */
const behind = [[-17, -118], [66, -205]].map(([x, z]) => (t: number): [number, number] => { const [a, b] = boat(t); return [a + x!, b + z!]; });

/** 船壳。u：船头 0，船尾 1；v：龙骨 0，船舷 1 */
const ends = (u: number) => Math.abs(u * 2 - 1);
const topAt = (u: number) => 1.15 + 2.7 * ends(u) ** 3.4;
const HULL = (u: number, v: number, side: number): V3 => {
  const wide = (SHIP.beam / 2) * (1 - ends(u) ** 2.3) ** 0.85;
  return [side * wide * v ** 0.62, mix(-0.75 + 3.2 * ends(u) ** 7, topAt(u), v), (u - 0.5) * SHIP.length * (1 + 0.05 * v)];
};

export const world: World<Path> = {
  story: {
    title: '长船', description: '低太阳，压着云，一条长船逆着光横过来，帆罩住太阳', beats: [{id: 'a', seconds: LONG, label: '长船横过落日'}], words: {}, narration: [],
    sound: {
      spaces: [{from: ['a', 0], kind: 'field'}],
      layers: [
        {kind: 'sea', from: ['a', 0], to: ['a', 1], gain: 0.8, along: [{at: ['a', 0], gain: 1}, {at: ['a', 0.8], gain: 0.9}, {at: ['a', 0.9], gain: 1.8}, {at: ['a', 1], gain: 2.6}]}, {kind: 'breeze', from: ['a', 0], to: ['a', 1], gain: 0.5, along: [{at: ['a', 0], gain: 1}, {at: ['a', 0.8], gain: 1}, {at: ['a', 0.92], gain: 2.2}, {at: ['a', 1], gain: 2.6}]}, {kind: 'wind', from: ['a', 0], to: ['a', 1], gain: 0.25},
        {kind: 'dread', from: ['a', 1.8 / LONG], to: ['a', MEET / LONG], gain: 0.5},
      ],
      hits: [   // 浪拍船身只有一次，正是船头压下去遮住太阳那一刻；吱呀三声，隔得开
        {kind: 'groan', at: ['a', 3.6 / LONG], gain: 0.8}, {kind: 'surge', at: ['a', 6.6 / LONG], gain: 0.6},
        {kind: 'groan', at: ['a', 7.9 / LONG], gain: 0.8}, {kind: 'groan', at: ['a', 9.25 / LONG], gain: 0.75},
      ],
      sprinkles: [], pads: [],
    },
  },
  fonts: ['title.woff2'],
  air: {haze: 1 / 9000, thick: 260, veil: 0, disc: 1, stars: 0, clouds: 2.4},
  createPath: timeline => ({
    timeline, lightAt: () => light, subjectAt: t => [boat(t)[0], 2, boat(t)[1]],
    cameraAt(t) {
      const [mx, mz] = boat(MEET), near = 25, u = ease(-1.5, MEET + 1.4, t);
      const x = mix(mx + 3.1, mx + 0.195 * near, u), z = mix(27.5, mz + near, u);
      const eye: V3 = [x, 1.45 + 0.6 * swell.heightAt(x, z, t, 9), z];
      return {eye, look: [eye[0] + 0.2, eye[1] + mix(2.2, 3.1, u), eye[2] - 30], up: [0.01 * Math.sin(t * 1.1), 1, 0], fov: 33, near: 0.3, far: 30000} as CameraPose;
    },
  }),
  look: cinema({grade: {...grades.sea, shutter: 0.3}}),
  build(stage) {
    const {three} = stage, sky = createSky(three, stage.noise, stage.air);
    const sea = createSea(stage, {swell, boats: 3, spray: true, deep: [0.005, 0.062, 0.064]});
    const ship = createLongship(stage), shadow = createShadow(stage, ship.solids, {center: [0, 4, 0], reach: 15, size: 2048, soft: 0.03});
    shadow.cover(sea, ...ship.solids);
    const page = createPage(three), lines = ['793 年的夏天，', '海上来了几条船。'].map((text, i) => page.add(createText(three, {text, size: 50, family: 'title', color: hex('#f6f1e6')}), 74, 112 + i * 66));
    return {
      objects: [sky.mesh, sea.mesh, shadow.mesh, ship.group, page.group],
      update(path, t) {
        const tracks = [boat, ...behind], rides = tracks.map(track => swell.ride(track, SHIP.length, t)), {at} = rides[0]!;
        ship.place(rides);
        sea.update({boats: tracks.map((track, i) => ({track, ...SHIP, spray: i ? 0 : 0.7}))}, t);
        shadow.refresh([at[0], at[1] + 4, at[2]]);
        page.follow(path.cameraAt(t));
        lines.forEach((line, i) => line.rise((t - 0.7 - i * 0.8) / 1.3, (t - 6 - i * 0.15) / 0.6));
      },
      dispose() { for (const part of [sky, sea, ship, shadow, page]) part.dispose(); },
    };
  },
};

function createLongship(stage: Stage) {
  const {three} = stage;
  // 船壳：一条条搭接的板，板边压着板边
  const NU = 90, NV = 30;
  const shell = (side: number) => {
    const spots: number[] = [], plank: number[] = [], faces: number[] = [];
    for (let i = 0; i <= NU; i += 1) for (let j = 0; j <= NV; j += 1) { const u = 0.004 + (0.992 * i) / NU; spots.push(...HULL(u, j / NV, side)); plank.push(u * SHIP.length, j / NV); }
    for (let i = 0; i < NU; i += 1) for (let j = 0; j < NV; j += 1) { const k = i * (NV + 1) + j, m = k + NV + 1; faces.push(...(side < 0 ? [k, m, k + 1, k + 1, m, m + 1] : [k, k + 1, m, k + 1, m + 1, m])); }
    const geometry = new three.BufferGeometry();
    geometry.setAttribute('position', new three.Float32BufferAttribute(spots, 3));
    geometry.setAttribute('aPlank', new three.Float32BufferAttribute(plank, 2));
    geometry.setIndex(faces);
    geometry.computeVertexNormals();
    return geometry;
  };
  const hulls = [-1, 1].map(side => createSolids(stage, {count: 3, geometry: shell(side), color: [0.17, 0.088, 0.04], roughness: 0.62, thin: true, surface: `{
    float row = vPlank.y*10., k = fract(row), along = vPlank.x*.35 + floor(row)*3.7;
    albedo *= .62 + .75*texture2D(uNoise, vec2(along*.22, row*.31)).r;
    albedo *= mix(.3, 1., smoothstep(0., .13, k))*(1. - .4*smoothstep(.006, 0., abs(fract(along*.9) - .5)));
    albedo *= mix(.42, 1., smoothstep(-.1, .55, vWorld.y)); rough = mix(.2, rough, smoothstep(.0, .6, vWorld.y)); }`}));
  // 帆：红白竖条的粗毛布，兜着风，背着太阳透亮
  const [SW, SH] = [9.4, 7.2], sheet = new three.PlaneGeometry(1, 1, 48, 36), p = sheet.getAttribute('position') as {count: number; getX(i: number): number; getY(i: number): number; setXYZ(i: number, x: number, y: number, z: number): void};
  for (let i = 0; i < p.count; i += 1) {
    const a = p.getX(i) * 2, b = p.getY(i) * 2, belly = (1 - a * a * 0.86) * (1 - ((b + 0.25) / 1.3) ** 2 * 0.72);
    p.setXYZ(i, (a * SW * (0.5 - 0.035 * belly) * (1 - 0.05 * (1 - b))), (b * SH) / 2 + 0.28 * a * a * clamp01(-b), -1.75 * belly);
  }
  sheet.computeVertexNormals();
  sheet.setAttribute('aCloth', new three.Float32BufferAttribute(Array.from({length: p.count}, (_, i) => [p.getX(i), p.getY(i), 0]).flat(), 3));                                                     // 条纹照没转之前的布来画
  const TILT = -0.62;
  sheet.rotateY(TILT).translate(0, 5.55, -0.35);
  const cloth = createSolids(stage, {count: 3, geometry: sheet, color: [0.72, 0.62, 0.46], roughness: 1, gloss: 0, thin: true, through: [1, 0.74, 0.44], surface: `{
    vec3 vLocal = vCloth;
    float at = vLocal.x/${(SW / 2).toFixed(2)}*4.5, k = abs(fract(at) - .5), red = step(.5, fract(at*.5 + .25)), seam = smoothstep(.5, .46, k), up = vLocal.y;
    float worn = texture2D(uNoise, vLocal.xy*.05).r, weave = .9 + .2*texture2D(uNoise, vLocal.xy*vec2(.9, .5)).g;
    albedo = mix(albedo, vec3(.30, .035, .02), red)*(.72 + .5*worn)*weave; through = mix(through, vec3(.5, .02, .015), red)*(.62 + .7*worn)*weave*seam;
    for (int i = 0; i < 3; i++) { float y = up + 1.9 - float(i)*1.05; albedo *= 1. - .3*smoothstep(.05, 0., abs(y)); through *= 1. - .45*smoothstep(.06, 0., abs(y)); }
    float sun = max(dot(normalize(vWorld - cameraPosition), uSun), 0.); through *= 1. + 1.1*pow(sun, 90.) + 3.*pow(sun, 1500.); }`});

  const shop = createWorkshop(stage, {size: 9}), oak = skins.wood([0.13, 0.065, 0.028]), pine = skins.wood([0.34, 0.2, 0.1]), rope = skins.plain([0.2, 0.15, 0.09], 1);
  // 龙骨往上卷成船头和船尾
  for (const end of [-1, 1]) {
    const z = end * SHIP.length / 2;
    shop.tube([[0, -0.4, z * 0.78], [0, 1.2, z * 0.985], [0, 3.3, z * 1.075], [0, 4.9, z * 1.085], [0, 5.75, z * 1.03], [0, 5.7, z * 0.965], [0, 5.25, z * 0.965], [0, 5.2, z * 0.995]], [0.24, 0.23, 0.21, 0.19, 0.17, 0.15, 0.13, 0.12], oak);
  }
  // 船舷顶上的厚边、桅杆、帆桁、甲板
  for (const side of [-1, 1]) shop.tube(Array.from({length: 25}, (_, i) => { const [x, y, z] = HULL(0.012 + (0.976 * i) / 24, 1, side); return [x, y + 0.03, z] as V3; }), 0.085, oak);
  shop.turned([[0.19, 0], [0.17, 6], [0.11, 10.1], [0.13, 10.15], [0.1, 10.35]], pine, {at: [0, 0, 0]});
  shop.tube([[-5 * Math.cos(TILT), 9.22, 5 * Math.sin(TILT) - 0.35], [0, 9.3, -0.35], [5 * Math.cos(TILT), 9.22, -5 * Math.sin(TILT) - 0.35]], [0.07, 0.13, 0.07], pine);
  shop.box([2.9, 0.1, 11.5], pine, {at: [0, 0.55, 0]});
  // 绳子：前后左右拉住桅杆，帆脚拉到船舷
  const line = (a: V3, b: V3, sag = 0.1) => shop.tube([a, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - sag, (a[2] + b[2]) / 2], b], 0.028, rope);
  line([0, 10, 0], [0, 4.4, -SHIP.length * 0.53], 0.25);
  line([0, 10, 0], [0, 4.4, SHIP.length * 0.53], 0.25);
  for (const side of [-1, 1]) for (const z of [1.3, 2.6]) line([0, 9.7, 0], [side * 2.2, 1.3, z]);
  const foot = (a: number): V3 => [a * SW * 0.46 * Math.cos(TILT), 2.2, -a * SW * 0.46 * Math.sin(TILT) - 0.35];
  line(foot(-1), [-2.1, 1.5, 5.5], 0.3);
  line(foot(1), [2.1, 1.5, 4.5], 0.3);
  // 舵桨
  shop.box([0.09, 3.6, 0.5], oak, {at: [1.55, 0.6, SHIP.length * 0.4], turn: [0.25, 0, 0]});
  // 船舷外一排圆盾
  const paints = [skins.paint([0.46, 0.05, 0.03]), skins.paint([0.62, 0.42, 0.12]), skins.paint([0.05, 0.055, 0.06])];
  for (const side of [-1, 1]) for (let i = 0; i < 12; i += 1) {
    const u = 0.21 + i * 0.053, [x, y, z] = HULL(u, 0.94, side);
    shop.within({at: [x + side * 0.09, y + 0.12, z], up: [side, 0.1, 0]}, () => {
      shop.turned([[0, 0], [0.47, 0], [0.49, 0.03], [0.47, 0.06], [0.14, 0.11], [0, 0.11]], paints[(i + (side > 0 ? 1 : 0)) % 3]!, {sides: 28});
      shop.turned([[0.13, 0.09], [0.12, 0.15], [0.06, 0.2], [0, 0.21]], skins.iron([0.12, 0.115, 0.11]), {sides: 18});
    });
  }
  // 船上的人：裹着斗篷坐着，只看得见头和肩
  const wool = [skins.cloth([0.07, 0.06, 0.05]), skins.cloth([0.13, 0.075, 0.04]), skins.cloth([0.05, 0.06, 0.07])];
  ([[-0.9, -4.6], [0.8, -5.4], [-0.7, -6.9], [0.9, 2.9], [-1, 3.6], [0.6, 4.9], [-0.7, 5.9], [1.1, 8], [0.2, -3.1]] as [number, number][]).forEach(([x, z], i) => {
    const tall = i === 7 ? 0.55 : 0;
    shop.turned([[0, 0], [0.42, 0], [0.36, 0.5 + tall], [0.25, 0.9 + tall], [0.1, 1.05 + tall], [0, 1.08 + tall]], wool[i % 3]!, {at: [x, 0.6, z], sides: 20});
    shop.turned([[0, 0], [0.09, 0.03], [0.125, 0.14], [0.115, 0.24], [0.06, 0.32], [0, 0.34]], i % 2 ? skins.iron([0.16, 0.155, 0.15]) : skins.plain([0.2, 0.12, 0.07], 0.9), {at: [x, 1.62 + tall, z], sides: 18});
  });
  const gear = shop.build({count: 3, wear: 0.25, grime: 0.35, dust: 0});
  const solids = [...hulls, cloth, gear];
  const place = (list: {at: V3; turn: V3}[]) => { for (const one of solids) { list.forEach(({at, turn}, i) => one.place(i, at, [1, 1, 1], turn)); one.commit(); } };
  return {solids, place, group: new three.Group().add(...solids.map(one => one.mesh)), dispose() { for (const one of solids) one.dispose(); }};
}
