/**
 * 灯下：夜里一张桌子，一盏台灯，几样小东西，四个短镜头（微距、推近、换焦点、退开）。
 * 看点都来自那一盏灯（写法见 stage/lamps.ts）：近处亮远处暗，影子贴着东西清楚、离远了散开，金币照得出灯口，映得旁边的纸发黄。
 */
import type * as THREE from 'three';
import {cinema, studio} from '../stage/cinema';
import {ease, hex, mix3, seededRandom, type V3} from '../stage/maths';
import {createSolids, type Matter} from '../stage/solids';
import {brick, cast, clay, frost, lacquer, paper, wood, woven} from '../stage/surfaces';
import {createShots} from '../stage/timeline';
import type {Light, Path, World} from '../stage/types';

/** 灯泡在哪，照向哪 */
const [BULB, AIM]: [V3, V3] = [[-1.05, 1.32, -0.25], [0.05, 0, 0.2]];
/** 屋里几乎全黑，只剩窗外一点冷光给轮廓托底 */
const night: Light = {sun: [-0.5, 0.45, -0.75], sunColor: [0.07, 0.11, 0.2], zenith: [0.004, 0.006, 0.011], horizon: [0.008, 0.009, 0.013], glow: [0, 0, 0], fog: 0};
const air = {haze: 0, veil: 0, disc: 0, stars: 0};

type Desk = Path & {focusAt(t: number): number};

export const world: World<Desk> = {
  story: {
    title: '灯下', description: '夜里一张桌子，一盏灯。',
    beats: [{id: 'coin', seconds: 2.6, label: '贴着金币'}, {id: 'letter', seconds: 2.6, label: '推近信纸'}, {id: 'focus', seconds: 2.8, label: '焦点从墨水瓶换到金币'}, {id: 'all', seconds: 3, label: '退开'}],
    words: {}, narration: [],
    sound: {layers: [{kind: 'air', from: ['coin', 0], to: ['all', 1], gain: 0.35}], hits: [{kind: 'click', at: ['coin', 0.3], gain: 0.3}], sprinkles: [], pads: [{from: ['coin', 0], to: ['all', 1], notes: [110, 165, 262], gain: 0.4}]},
  },
  air,
  look: cinema<Desk>({
    grade: {...studio, exposure: 1.05, bloom: 0.25, bloomFrom: 1.6, contrast: 1.08, vignette: 0.3, grain: 0.012, contact: 0.9},
    air,
    extras: () => ({focus: (path, t) => ({distance: path.focusAt(t), blur: [0.7, 0.45, 1.1, 0.25][path.cameraAt(t).shot ?? 0]!})}),
  }),
  createPath(timeline) {
    const cameraAt = createShots(timeline, [
      {beat: 'coin', at: 0, from: {eye: [-0.2, 0.3, 1.5], look: [0.22, 0.04, 0.62], fov: 30}, to: {eye: [0.12, 0.29, 1.52], look: [0.36, 0.04, 0.62], fov: 30}},
      {beat: 'letter', at: 0, from: {eye: [0.15, 1.65, 1.9], look: [-0.25, 0, 0.3], fov: 32}, to: {eye: [-0.08, 1.2, 1.35], look: [-0.3, 0, 0.25], fov: 32}},
      {beat: 'focus', at: 0, from: {eye: [1.55, 0.55, 1.75], look: [0.35, 0.16, 0.25], fov: 28}},
      {beat: 'all', at: 0, from: {eye: [0.7, 1.45, 3.6], look: [-0.15, 0.45, -0.1], fov: 34}, to: {eye: [0.95, 1.65, 4.1], look: [-0.15, 0.45, -0.1], fov: 34}},
    ]);
    const away = (t: number, at: V3) => Math.hypot(...cameraAt(t).eye.map((v, i) => v - at[i]!));
    const focusAt = (t: number) => {
      const shot = cameraAt(t).shot;
      if (shot === 0) return away(t, [0.38, 0.05, 0.66]);
      if (shot === 1) return away(t, [-0.3, 0, 0.3]);
      if (shot === 2) return away(t, mix3([0.72, 0.22, -0.2], [0.42, 0.05, 0.64], ease(timeline.when('focus', 0.3), timeline.when('focus', 0.7), t)));
      return away(t, [0, 0.25, 0.1]);
    };
    return {
      timeline, cameraAt, focusAt, lightAt: () => night,
      lampsAt: () => [{at: BULB, aim: AIM, color: [1, 0.68, 0.38], power: 6.5, size: 0.22, beam: 125}],
    };
  },

  build(stage) {
    const {three} = stage;
    const random = seededRandom(stage.seed);
    const parts: ReturnType<typeof createSolids>[] = [];
    const one = (geometry: THREE.BufferGeometry, matter: Omit<Matter, 'geometry'>, at: V3 = [0, 0, 0], turn: V3 = [0, 0, 0]) => {
      const part = createSolids(stage, {geometry, ...matter});
      part.place(0, at, [1, 1, 1], turn);
      parts.push(part);
      return part;
    };
    const lathe = (points: [number, number][]) => new three.LatheGeometry(points.map(p => new three.Vector2(...p)), 72);

    one(new three.BoxGeometry(5.4, 0.2, 2.8), wood({color: hex('#5b3620'), scale: 0.9}), [0, -0.1, 0]);
    one(new three.PlaneGeometry(9, 5), brick({scale: 1}), [0, 1.2, -1.45]);
    one(new three.BoxGeometry(1.5, 0.012, 1.15), woven({color: hex('#2f4a46'), scale: 1}), [-0.32, 0.006, 0.32], [0, 0.12, 0]);
    // 信纸：几行字是画上去的深色短道
    const page = paper({color: hex('#cbb894')});
    one(new three.BoxGeometry(0.8, 0.008, 1), {
      ...page,
      surface: `${page.surface}{ float row = vLocal.z*13., word = noiseOn(vec3(vLocal.x*7., floor(row)*.37, .5), vec3(0., 0., 1.)).r;
        float ink = stripe(row, .34)*step(.38, word)*step(abs(vLocal.x), .31)*step(abs(vLocal.z), .39)*step(0., n.y - .5);
        albedo = mix(albedo, vec3(.02, .015, .012), ink*.92); }`,
    }, [-0.32, 0.018, 0.3], [0, -0.14, 0]);

    // 金币：一摞加几枚散着的
    const coin = lathe([[0, -0.017], [0.098, -0.017], [0.108, -0.01], [0.108, 0.01], [0.098, 0.017], [0.082, 0.017], [0.078, 0.011], [0, 0.011]]);
    const coins = createSolids(stage, {geometry: coin, count: 14, ...cast({color: hex('#e8b552'), scale: 2.5})});
    for (let i = 0; i < 14; i += 1) {
      const stacked = i < 8;
      const loose: [number, number][] = [[0.3, 0.66], [0.46, 0.74], [0.18, 0.76], [0.6, 0.55], [0.37, 0.52], [0.12, 0.93]];
      const [x, z] = stacked ? [0.55 + (random() - 0.5) * 0.025, 0.36 + (random() - 0.5) * 0.025] : loose[i - 8]!;
      coins.place(i, [x, stacked ? 0.018 + i * 0.034 : 0.018 + (i === 10 ? 0.02 : 0), z], [1, 1, 1], [i === 10 ? 0.22 : 0, random() * 6, 0]);
    }
    parts.push(coins);

    // 墨水瓶和一支笔
    one(lathe([[0, 0], [0.15, 0], [0.17, 0.03], [0.17, 0.2], [0.13, 0.26], [0.07, 0.27], [0.07, 0.31], [0, 0.31]]), frost({color: hex('#35577a')}), [0.72, 0, -0.2]);
    one(new three.CylinderGeometry(0.085, 0.085, 0.05, 40), cast({color: hex('#b9863c'), scale: 3}), [0.72, 0.335, -0.2]);
    one(new three.CylinderGeometry(0.018, 0.03, 0.85, 20), lacquer({color: hex('#171310')}), [0.2, 0.05, -0.12], [0, 0.5, Math.PI / 2 - 0.02]);
    // 杯子和两本书
    one(lathe([[0, 0], [0.14, 0], [0.18, 0.03], [0.2, 0.32], [0.183, 0.325], [0.165, 0.05], [0, 0.045]]), {...lacquer({color: hex('#d8cdb8')}), thin: true}, [1.25, 0, 0.2]);
    one(new three.BoxGeometry(0.85, 0.11, 0.6), woven({color: hex('#6a2320'), scale: 2.2}), [1.25, 0.055, -0.75], [0, -0.28, 0]);
    one(new three.BoxGeometry(0.74, 0.09, 0.52), woven({color: hex('#22324a'), scale: 2.2}), [1.22, 0.155, -0.74], [0, -0.1, 0]);
    one(new three.SphereGeometry(0.11, 48, 32), clay({color: hex('#8c3b22'), scale: 4}), [1.05, 0.1, 0.62]);

    // 台灯：底座、弯杆、灯罩、灯泡。灯罩口对着 AIM
    const brass = cast({color: hex('#8a6a34'), scale: 1.5});
    one(lathe([[0, 0], [0.26, 0], [0.26, 0.03], [0.2, 0.065], [0.04, 0.085], [0, 0.085]]), brass, [-1.62, 0, -0.55]);
    const toward = new three.Vector3(...AIM).sub(new three.Vector3(...BULB)).normalize();
    const back = (far: number) => new three.Vector3(...BULB).addScaledVector(toward, -far);
    const arm = new three.CatmullRomCurve3([new three.Vector3(-1.62, 0.07, -0.55), new three.Vector3(-1.72, 0.9, -0.55), new three.Vector3(-1.5, 1.55, -0.45), back(0.24)]);
    one(new three.TubeGeometry(arm, 60, 0.022, 10), brass);
    const shade = lathe([[0.045, 0.24], [0.09, 0.2], [0.14, 0.13], [0.2, 0.02], [0.23, -0.05]]);
    shade.applyQuaternion(new three.Quaternion().setFromUnitVectors(new three.Vector3(0, -1, 0), toward));
    one(shade, {
      color: hex('#163b2e'), roughness: 0.18, thin: true,
      // 朝里的一面是被灯泡照亮的奶白色：眼睛在这一点的“轴心那一侧”，看到的就是里面
      declare: 'uniform vec3 uAxis;', uniforms: {uAxis: {value: toward}},
      surface: 'if (dot(vLocal - uAxis*dot(vLocal, uAxis), cameraPosition - vWorld) < 0.) { albedo = vec3(.5, .42, .3); glow = vec3(1.3, .85, .45); }',
    }, back(0.03).toArray() as V3);
    one(new three.SphereGeometry(0.06, 32, 20), {color: [0.8, 0.7, 0.5], surface: 'glow = vec3(6., 4., 2.);'}, back(0.04).toArray() as V3);

    for (const part of parts) part.commit();
    return {
      objects: parts.map(part => part.mesh),
      update() {},
      dispose() { for (const part of parts) part.dispose(); },
    };
  },
};
