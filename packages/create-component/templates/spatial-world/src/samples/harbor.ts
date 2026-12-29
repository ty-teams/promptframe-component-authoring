/**
 * 雾里看见灯：海上起雾，小渔船找不到岸，绕了一大圈。一束灯光从浪尖上扫过来，它掉头朝光走。
 * 镜头从浪尖一路升上去：先看见水面上那一圈冤枉路，再从云缝里慢慢钻出来，岛和灯塔其实就在前面，航迹正指着它。
 *
 * 适合：迷路和找到方向、局部和全局、个人和大势、航海和救援，凡是“当时看不见，站高了才看见”的事。
 * 别用：主角的脸和动作要一直看得见的事；屋里、城里的事；要讲清一步步怎么做的事。镜头一升上去，人就只剩一个点。
 *
 * 几个亮点，都能单独拿走：
 *   贴着浪尖起伏的机位   createPath 里 low 那一行，机位高度跟着 swell.heightAt 走
 *   航迹把来路写在水面上  HEADING 一张表：几秒前船头朝哪。船怎么绕，水面上就留下什么线
 *   从云缝里钻出来       weather 的 layer 加 SHIFT、GAP：云团一两百米一个，镜头每秒只升一百米，云一团团从旁边落下去，缝里一直看得见船。
 *                      SHIFT 挑哪一片云放在镜头前，GAP 在云里留一个口子，免得挡住船。云团小、升得快，就只剩一帧白
 *   云上的冷影子暖亮面    lightAt 里 up 那一行，升到云上时把天顶调蓝一点；镜头要朝着太阳那一侧看，云边才亮
 *   转着的灯塔          createIsland 的 beam 和 flare，扫到镜头那一下晃一下眼
 * 只要其中一个：云缝那段只留 createBillow、weather 和机位的三张表；贴着水面那段只留 createSea、swell 和 createBoat。
 *
 * 公里级的大场面怎么搭，看这一份：海用 `stage/sea.ts`，云用 `stage/billow.ts` 的 layer，光只写几点钟。
 * 换成别的：渡轮、鲸、帆船改 createBoat；从哪来到哪去改 HEADING；灯塔换成冰山、城市、另一条船改 createIsland。
 */
import type * as THREE from 'three';
import {createBillow, type Billow} from '../stage/billow';
import {cinema, studio} from '../stage/cinema';
import {add, clamp01, curve, ease, hex, mix, scale, type V3} from '../stage/maths';
import {createPoints} from '../stage/points';
import {createSea, createSwell} from '../stage/sea';
import {createShadow, createSolids} from '../stage/solids';
import {createSky} from '../stage/sky';
import {hourLight, type Timeline} from '../stage/timeline';
import type {Path, Stage, World} from '../stage/types';

/** 一个单位一米，前方是 -z。灯塔的灯在哪 */
const LAMP: V3 = [40, 92, -2900];
const swell = createSwell({height: 1.5, from: 130});
/** 船头朝哪，从 -z 往右数多少度。开拍以前绕了一整圈，航迹靠它倒推；360 是正对着灯塔 */
const HEADING = {at: [-200, -115, -90, -62, -36, -12], turn: [10, 26, 55, 180, 300, 386]};
const SPEED = 5;
/** 哪一片云放在镜头前；云里留一个口子，在最后的机位和船的连线上 */
const SHIFT: [number, number] = [54218, 32222];
const GAP = {at: [-270, 600, 900] as V3, radius: 270};

type Harbor = Path & {boat(t: number): [number, number]; flash(t: number): number; beam(t: number): number; weather(t: number): Billow};

function createPath(timeline: Timeline): Harbor {
  const {when, total} = timeline;
  const [seen, rise, cloud, above] = [when('wave', 0.56), when('rise', 0), when('cloud', 0), when('above', 0)];

  // ---- 船：先写每一刻朝哪，再一步一步加出位置
  const heading = curve([...HEADING.at, seen + 0.2, seen + 3.4], [...HEADING.turn, 408, 360]);
  const [from, step] = [-260, 0.25];
  const spots: [number, number][] = [[0, 0]];
  const go = (t: number, seconds: number): [number, number] => { const a = (heading(t + seconds / 2) * Math.PI) / 180; return [Math.sin(a) * SPEED * seconds, -Math.cos(a) * SPEED * seconds]; };
  for (let i = 0; i < (total + 2 - from) / step; i += 1) { const [dx, dz] = go(from + i * step, step); spots.push([spots[i]![0] + dx, spots[i]![1] + dz]); }
  const place = (t: number): [number, number] => {
    const i = Math.max(0, Math.min(spots.length - 1, Math.floor((t - from) / step)));
    const [dx, dz] = go(from + i * step, t - from - i * step);
    return [spots[i]![0] + dx, spots[i]![1] + dz];
  };
  const [homeX, homeZ] = place(rise);   // 升起来的那一刻，船正好在原点
  const boat = (t: number): [number, number] => { const [x, z] = place(t); return [x - homeX, z - homeZ]; };

  // ---- 灯：转一圈 2.6 秒，seen 时第一次扫过船
  const beam = (t: number) => ((t - seen) / 2.6) * Math.PI * 2;
  const flash = (t: number) => Math.exp(-(((Math.sin(beam(t) / 2)) / 0.13) ** 2));

  // ---- 镜头：高度和退后多远都按倍数走，升得才匀
  const at = [0, rise, mix(rise, cloud, 0.34), mix(rise, cloud, 0.7), cloud, mix(cloud, above, 0.5), above, mix(above, total, 0.45), total];
  const later = (seconds: number) => at.map((one, i) => (i && i < at.length - 1 ? one + seconds : one));                 // 机位先走，再转头，最后才换焦距，三样不一起起停
  const byTimes = (values: number[]) => { const line = curve(at, values.map(Math.log)); return (t: number) => Math.exp(line(t)); };
  const high = byTimes([1.7, 3.4, 24, 130, 360, 600, 960, 1290, 1400]);
  const back = byTimes([16, 21, 36, 130, 400, 720, 1130, 1600, 1760]);
  const aside = curve(at, [-9, -3, -2, 0, -20, -120, -380, -760, -900]);   // 上到云上再绕到侧面，船、航迹、灯塔连成一条斜线，迎着太阳看，云边是亮的
  const down = curve(later(0.25), [1.5, 4.5, 27, 42, 40, 34, 25, 20.5, 20]);
  const yaw = curve(later(0.25), [17, 5, 1, 0, 1, 5, 12, 17, 18.5]);
  const fov = curve(later(0.45), [42, 42, 46, 50, 52, 52, 50, 47, 46]);
  const tall = timeline.story.frame === 'portrait';
  return {
    timeline, boat, flash, beam, subjectAt: t => [boat(t)[0], 0, boat(t)[1]],
    cameraAt(t) {
      const [x, z] = boat(t), [ex, ez] = [x + aside(t), z + back(t)];
      const low = 1 - ease(rise - 0.2, rise + 0.9, t);                              // 贴着水面时跟着浪一起起伏
      const eye: V3 = [ex, high(t) + (low > 0 ? low * swell.heightAt(ex, ez, t, 14) : 0), ez];
      const [a, d] = [(yaw(t) * Math.PI) / 180, (down(t) * Math.PI) / 180];
      const look = add(eye, [Math.sin(a) * Math.cos(d) * 100, -Math.sin(d) * 100, -Math.cos(a) * Math.cos(d) * 100]);
      return {eye, look, up: [0.012 * low * Math.sin(t * 1.7), 1, 0], fov: tall ? fov(t) * 1.3 : fov(t), near: Math.max(0.2, eye[1] * 0.02), far: 40000};
    },
    lightAt: t => { const light = hourLight(mix(17.5, 17.8, t / total), 52, high(t)), [r, g, b] = light.zenith, up = ease(cloud, above, t); return {...light, zenith: [r, g * mix(1, 1.15, up), b * mix(1, 1.5, up)]}; },   // 云上的影子偏蓝，亮面才显得暖
    weather: () => ({wind: [-5, 0, 3], layer: {bottom: 430, top: 930, cover: 0.5, puff: 190, patchy: 1, shift: SHIFT, hole: GAP}}),
  };
}

/** 贴着水面薄薄一层雾：水上只看得到七百米，升到一两百米就透亮了 */
const air = {haze: 1 / 700, thick: 55, veil: 0.6, disc: 1, stars: 0};

export const world: World<Harbor> = {
  story: {
    title: '雾里看见灯', description: '海上起雾，小渔船绕了一大圈找不到岸。一束灯光扫过来，它掉头朝光走。升到云上才看见，灯塔就在前面。',
    beats: [{id: 'wave', seconds: 2.7, label: '雾里只有浪，一束光扫过来'}, {id: 'rise', seconds: 3.3, label: '船朝光走，身后绕了一大圈'}, {id: 'cloud', seconds: 3.4, label: '穿过云'}, {id: 'above', seconds: 3.8, label: '灯塔就在前面'}],
    words: {}, narration: [],
    sound: {
      spaces: [{from: ['wave', 0], kind: 'field'}],
      layers: [
        {kind: 'waves', from: ['wave', 0], to: ['rise', 0.85], gain: 0.8}, {kind: 'hum', from: ['wave', 0], to: ['rise', 0.35], gain: 0.4},
        {kind: 'wind', from: ['wave', 0.6], to: ['above', 0.6], gain: 1, follow: 0.4}, {kind: 'air', from: ['cloud', 0], to: ['above', 1], gain: 0.7},
      ],
      hits: [
        {kind: 'splash', at: ['wave', 0.2], gain: 0.4}, {kind: 'whoosh', at: ['wave', 0.5], gain: 0.4}, {kind: 'chime', at: ['wave', 0.56], gain: 0.5},
        {kind: 'whoosh', at: ['rise', 0.75], gain: 0.6}, {kind: 'whoosh', at: ['cloud', 0.22], gain: 0.4}, {kind: 'drum', at: ['above', 0.02], gain: 0.5},
        {kind: 'chime', at: ['above', 0.09], gain: 0.4}, {kind: 'chime', at: ['above', 0.88], gain: 0.5},
      ],
      sprinkles: [{kind: 'bubbles', from: ['wave', 0], to: ['rise', 0.3], perSecond: 5, gain: 0.25}],
      pads: [
        {from: ['wave', 0], to: ['wave', 0.55], notes: [98, 146.8], gain: 0.4}, {from: ['wave', 0.56], to: ['cloud', 0.6], notes: [98, 146.8, 246.9], gain: 0.75},
        {from: ['cloud', 0.45], to: ['above', 1], notes: [130.8, 196, 246.9, 329.6], gain: 0.75},
      ],
    },
  },
  air, createPath,
  look: cinema<Harbor>({
    grade: {...studio, exposure: 1.05, contrast: 1.08, vignette: 0.13, bloomFrom: 1.5, bloom: 0.3, saturation: 1.04, shutter: 0.35, contact: 0.5},
    air,
    extras: stage => ({volume: createBillow<Harbor>(stage, (path, t) => path.weather(t))}),
  }),
  build(stage) {
    const {three} = stage;
    const sky = createSky(three, stage.noise, stage.air);
    const sea = createSea(stage, {swell, boats: 1, clouds: true, deep: [0.003, 0.026, 0.052]});
    const boat = createBoat(stage);
    const island = createIsland(stage);
    const shadow = createShadow(stage, boat.solids, {center: [0, 0, 0], reach: 11, size: 1536, soft: 0.03});
    shadow.cover(sea, ...boat.solids);
    return {
      objects: [sky.mesh, sea.mesh, shadow.mesh, boat.group, ...island.objects],
      front: island.front,
      update(path, t, height) {
        const flash = path.flash(t), {eye} = path.cameraAt(t);
        const {at, turn} = swell.ride(path.boat, 12, t);
        boat.group.position.set(at[0], at[1] - 0.12, at[2]);
        boat.group.rotation.set(...turn);
        boat.update(flash, at, ease(path.timeline.when('wave', 0.62), path.timeline.when('wave', 0.92), t));
        const {when} = path.timeline, veiled = ease(when('cloud', 0.1), when('cloud', 0.3), t) * (1 - ease(when('cloud', 0.88), when('above', 0.16), t));   // 灯点画在最前面，云挡在中间的那几秒先收掉
        island.update(path.beam(t), flash, ease(60, 500, eye[1]), height, 1 - veiled);
        sea.update({
          boats: [{track: path.boat, length: 12, beam: 3.9, fade: 240}], weather: path.weather(t),
          lamps: [
            {at: LAMP, color: scale([1, 0.86, 0.6], mix(40, 5, ease(60, 600, eye[1])) * flash), reach: 1500},        // 灯塔扫过来，水面上拉出一条
            {at: add(at, [0, 5.2, 0]), color: [3, 1.7, 0.7], reach: 5},                // 船上的灯
            {at: [260, 30, -2850], color: [5, 2.6, 0.9], reach: 90},                   // 港口
          ],
        }, t);
        shadow.refresh(add(at, [0, 1, 0]));
      },
      dispose() { for (const part of [sky, sea, boat, island, shadow]) part.dispose(); },
    };
  },
};

/** 把许多小块拼成一个几何体，每块自己的颜色和粗糙度（加 2 是发光），一次就画完 */
function createKit(three: Stage['three']) {
  const [position, normal, tint]: number[][] = [[], [], []];
  const [matrix, spin, euler] = [new three.Matrix4(), new three.Quaternion(), new three.Euler()];
  return {
    put(shape: THREE.BufferGeometry, color: V3, rough: number, at: V3 = [0, 0, 0], turn: V3 = [0, 0, 0], size: V3 = [1, 1, 1]) {
      const flat = (shape.index ? shape.toNonIndexed() : shape).applyMatrix4(matrix.compose(new three.Vector3(...at), spin.setFromEuler(euler.set(...turn)), new three.Vector3(...size)));
      for (const n of flat.attributes.position!.array) position.push(n);
      for (const n of flat.attributes.normal!.array) normal.push(n);
      for (let i = 0; i < flat.attributes.position!.count; i += 1) tint.push(...color, rough);
      flat.dispose(); shape.dispose();
    },
    done() {
      const geometry = new three.BufferGeometry();
      for (const [name, list, size] of [['position', position, 3], ['normal', normal, 3], ['aTint', tint, 4]] as const) geometry.setAttribute(name, new three.Float32BufferAttribute(list, size));
      return geometry;
    },
  };
}

/** 十二米的小渔船，船头朝 -z，吃水线在 y = 0 */
function createBoat(stage: Stage) {
  const {three} = stage;
  const kit = createKit(three);
  const [paint, white, wood, dark, steel] = [hex('#1f6a78'), hex('#e6dfcf'), hex('#8a5a34'), hex('#1b1d20'), hex('#7d8286')];
  const half = (u: number) => 1.95 * (u < 0.45 ? Math.sin((Math.PI / 2) * (u / 0.45)) ** 0.75 : 1 - 0.14 * ((u - 0.45) / 0.55) ** 2);   // u：船头 0，船尾 1
  const sheer = (u: number) => 0.95 + 1.1 * (1 - u) ** 2.4 + 0.15 * u * u;
  const along = (u: number, v: number) => mix(-6.3, 5.7, u) + 0.9 * (1 - v) * (1 - u) ** 5;
  /** 一张曲面：u 从船头到船尾，v 从一边到另一边 */
  const sheet = (nu: number, nv: number, at: (u: number, v: number) => V3, flip = false) => {
    const spots: number[] = [], faces: number[] = [];
    for (let i = 0; i <= nu; i += 1) for (let j = 0; j <= nv; j += 1) spots.push(...at(i / nu, j / nv));
    for (let i = 0; i < nu; i += 1) for (let j = 0; j < nv; j += 1) { const k = i * (nv + 1) + j, m = k + nv + 1; faces.push(...(flip ? [k, m, k + 1, k + 1, m, m + 1] : [k, k + 1, m, k + 1, m + 1, m])); }
    const geometry = new three.BufferGeometry();
    geometry.setAttribute('position', new three.Float32BufferAttribute(spots, 3));
    geometry.setIndex(faces);
    geometry.computeVertexNormals();
    return geometry;
  };
  const side = (s: number, v0: number, v1: number, out: number) => (u: number, j: number): V3 => {
    const v = mix(v0, v1, j), flare = 0.4 + 0.75 * (1 - u) ** 3;
    return [s * (half(u) * v ** flare + out), mix(-0.8 + 0.5 * (1 - u) ** 6, sheer(u), v ** 1.25), along(u, v)];
  };
  const bands: [number, number, V3, number][] = [[0, 0.52, hex('#7a2417'), 0.7], [0.52, 0.86, paint, 0.42], [0.86, 1, white, 0.45]];
  for (const s of [-1, 1]) {
    for (const [v0, v1, color, rough] of bands) kit.put(sheet(56, 8, side(s, v0, v1, 0), s < 0), color, rough);
    kit.put(sheet(56, 3, side(s, 0.78, 1, -0.07), s > 0), white, 0.6);                                               // 船舷里面
    const rail = Array.from({length: 24}, (_, i) => new three.Vector3(...side(s, 1, 1, -0.03)(i / 23, 0)));
    kit.put(new three.TubeGeometry(new three.CatmullRomCurve3(rail), 60, 0.075, 8), wood, 0.6);
  }
  kit.put(sheet(1, 12, (i, j) => { const v = Math.abs(j * 2 - 1), p = side(j < 0.5 ? -1 : 1, 1, 1, 0)(1, 0); return [p[0] * (i ? v ** 0.4 : v ** 0.4), i ? sheer(1) : mix(-0.8, sheer(1), v ** 3.1), 5.7]; }), paint, 0.42);   // 船尾板
  const floor = (u: number) => sheer(u) - 0.42;
  kit.put(sheet(40, 2, (u, j) => [(j * 2 - 1) * half(u) * 0.97, floor(u), along(u, 0.9)], true), hex('#6d5a45'), 0.85);

  const box = (w: number, h: number, d: number) => new three.BoxGeometry(w, h, d);
  const pole = (r: number, h: number, r2 = r) => new three.CylinderGeometry(r2, r, h, 14);
  // 驾驶室：窗户亮着灯
  const deck = floor(0.4);
  kit.put(box(2.05, 1.95, 2.3), white, 0.55, [0, deck + 0.97, -1.1]);
  kit.put(box(2.45, 0.12, 2.9), paint, 0.5, [0, deck + 2.0, -1.15], [0.03, 0, 0]);
  const lit: V3 = [1.5, 0.72, 0.24];
  for (const x of [-0.66, 0, 0.66]) kit.put(box(0.56, 0.6, 0.05), lit, 2.3, [x, deck + 1.42, -2.26]);
  for (const s of [-1, 1]) for (const z of [-1.75, -1.05]) kit.put(box(0.05, 0.56, 0.52), lit, 2.3, [s * 1.03, deck + 1.42, z]);
  kit.put(box(0.6, 0.5, 0.05), lit, 2.3, [-0.45, deck + 1.45, 0.06]);
  kit.put(box(0.72, 1.6, 0.05), wood, 0.7, [0.45, deck + 0.82, 0.07]);
  // 桅杆、吊杆、天线、灯
  const top = deck + 2;
  kit.put(pole(0.06, 2.9, 0.04), steel, 0.5, [0, top + 1.4, -0.4]);
  kit.put(pole(0.035, 1.1), steel, 0.5, [0, top + 2.1, -0.4], [0, 0, Math.PI / 2]);
  kit.put(pole(0.06, 4.3, 0.045), wood, 0.7, [0, top + 0.95, 1.45], [1.12, 0, 0]);
  kit.put(box(1, 0.1, 0.16), white, 0.5, [0, top + 0.42, -1.5], [0, 0.5, 0]);
  kit.put(new three.SphereGeometry(0.1, 14, 10), [16, 11, 5.5], 2.3, [0, top + 2.95, -0.4]);
  for (const s of [-1, 1]) kit.put(new three.SphereGeometry(0.075, 12, 8), s > 0 ? [0.5, 6, 1.6] : [8, 0.5, 0.3], 2.3, [s * 1.2, top + 0.14, -2.3]);
  // 船尾：网机、鱼筐、浮球、轮胎
  const aft = floor(0.85);
  kit.put(pole(0.42, 1.7), hex('#2f7d5b'), 0.95, [0, aft + 0.62, 4.35], [0, 0, Math.PI / 2]);
  for (const s of [-1, 1]) { kit.put(pole(0.56, 0.07), steel, 0.5, [s * 0.9, aft + 0.62, 4.35], [0, 0, Math.PI / 2]); kit.put(box(0.1, 0.75, 0.3), steel, 0.5, [s * 1.02, aft + 0.35, 4.35]); }
  const crates: [number, number, number, string][] = [[-1.05, 0, 2.2, '#c96a1e'], [-1.05, 0.34, 2.24, '#2456a0'], [-1.02, 0, 3.02, '#2456a0'], [-0.35, 0, 2.3, '#c9c4b4'], [1.1, 0, 3.0, '#c96a1e']];
  for (const [x, y, z, color] of crates) kit.put(box(0.62, 0.3, 0.74), hex(color), 0.6, [x, aft + 0.16 + y, z], [0, 0.1 * x, 0]);
  for (const [i, z] of [-2.6, 0.1, 2.7].entries()) for (const s of [-1, 1]) kit.put(new three.TorusGeometry(0.27, 0.1, 10, 20), dark, 0.9, [s * (half((z + 6.3) / 12) + 0.03), sheer((z + 6.3) / 12) - 0.42 - i * 0.03, z], [0, Math.PI / 2, 0]);
  for (const [x, y, z] of [[1.25, 0.95, 1.4], [1.32, 0.82, 1.9], [-1.38, 0.9, 0.9]] as V3[]) kit.put(new three.SphereGeometry(0.21, 18, 14), hex('#e0561c'), 0.45, [x, aft + y - 0.35, z]);
  // 船上的人：黄雨衣，站在驾驶室后面
  const [MAN, coat]: [V3, V3] = [[0.72, aft, 1.35], hex('#e0a81c')];   // 粗糙度 0.62 以上的不长锈
  kit.put(new three.LatheGeometry([[0.14, 0], [0.17, 0.1], [0.15, 0.55], [0.25, 0.6], [0.23, 1], [0.24, 1.3], [0.13, 1.47], [0.06, 1.5]].map(([x, y]) => new three.Vector2(x, y)), 20), coat, 0.62, MAN);
  kit.put(new three.SphereGeometry(0.12, 16, 12), hex('#b9855f'), 0.6, add(MAN, [0, 1.6, 0]));
  kit.put(new three.ConeGeometry(0.21, 0.2, 20), coat, 0.62, add(MAN, [0, 1.74, 0]));

  const lamp = {uLamp: {value: new three.Vector3()}, uFrom: {value: new three.Vector3()}};
  const lampLit = 'glow += albedo*uLamp*max(dot(n, uFrom), 0.);';                                                    // 灯塔扫过来时，朝着它的一面亮一下
  const declare = 'uniform vec3 uLamp; uniform vec3 uFrom;';
  const body = createSolids(stage, {
    geometry: kit.done(), color: [1, 1, 1], uniforms: lamp, declare,
    surface: `if (vTint.a < 2.) { vec4 g = ownNoise(.7), s = ownNoise(3.1); albedo *= .72 + .5*g.g; albedo = mix(albedo, vec3(.16, .06, .025), smoothstep(.62, .85, g.r*.5 + s.g*.5)*.55*step(fract(vTint.a), .61)); rough = clamp(rough + (s.b - .5)*.3, .1, 1.); } ${lampLit}`,
  });
  const arm = createSolids(stage, {geometry: new three.CapsuleGeometry(0.06, 0.5, 6, 12).translate(0, -0.27, 0), count: 2, color: coat, roughness: 0.5, uniforms: lamp, declare, surface: lampLit});
  body.commit();
  const group = new three.Group().add(body.mesh, arm.mesh);
  return {
    group, solids: [body, arm],
    /** point：手抬起来指着光，0 到 1 */
    update(flash: number, at: V3, point: number) {
      lamp.uLamp.value.set(1, 0.84, 0.58).multiplyScalar(flash * 2.6);
      lamp.uFrom.value.set(LAMP[0] - at[0], LAMP[1] - at[1], LAMP[2] - at[2]).normalize();
      arm.place(0, add(MAN, [0.24, 1.33, 0]), [1, 1, 1], [0, 0, 0.12]);
      arm.place(1, add(MAN, [-0.22, 1.33, 0]), [1, 1, 1], [0, -0.7 * point, mix(-0.12, -1.85, point)]);
      arm.commit();
    },
    dispose() { body.dispose(); arm.dispose(); },
  };
}

/** 岛、灯塔、港口的灯，还有转着的那束光 */
function createIsland(stage: Stage) {
  const {three} = stage;
  // ---- 岛：一圈圈往外铺的格子，中间高，朝船这边伸出一个岬角，灯塔就立在上面
  const [CENTER, WIDE]: [V3, number] = [[330, 0, -3500], 760];
  const [CAPE_X, CAPE_Z] = [LAMP[0] - CENTER[0], LAMP[2] - CENTER[2]];
  const bumps = (x: number, z: number) => Math.sin(x * 0.011 + 1.7 * Math.sin(z * 0.007)) * 0.5 + Math.sin(z * 0.017 + 1.3 * Math.sin(x * 0.013 + 2)) * 0.3 + Math.sin((x + z) * 0.037 + Math.sin(x * 0.029)) * 0.13 + Math.sin((x - z) * 0.071) * 0.06;
  const heightAt = (x: number, z: number) => {
    const shore = 1 + 0.16 * bumps(x * 1.6 + 300, z * 1.6);
    const main = clamp01(1 - Math.hypot(x / 1.25, z) / (WIDE * 0.62 * shore));
    const cape = clamp01(1 - Math.hypot((x - CAPE_X * 0.86) / 1.1, (z - CAPE_Z * 0.86) / 1.5) / (190 * shore));
    return Math.max(168 * main ** 1.15 * (1 + 0.42 * bumps(x, z)), 62 * cape ** 0.55 * (1 + 0.16 * bumps(x * 3, z * 3))) + 9 * bumps(x * 4, z * 4) * Math.min(1, (main + cape) * 5) - 7;
  };
  const land = new three.PlaneGeometry(WIDE * 2.2, WIDE * 2.2, 260, 260).rotateX(-Math.PI / 2);
  const spots = land.attributes.position!;
  for (let i = 0; i < spots.count; i += 1) spots.setY(i, heightAt(spots.getX(i), spots.getZ(i)));
  land.computeVertexNormals();
  const ground = createSolids(stage, {
    geometry: land, color: hex('#3d4a2c'), roughness: 0.95,
    surface: /* glsl */ `{
      vec4 g = noiseOn(vWorld*.0045, n), s = noiseOn(vWorld*.021, n);
      albedo *= .55 + .8*g.g + .3*(s.g - .5);
      float bare = smoothstep(.86, .66, n.y + (s.g - .5)*.25);
      albedo = mix(albedo, mix(vec3(.2, .155, .115), vec3(.1, .08, .065), s.r), max(bare, smoothstep(9., 3., vWorld.y)));   // 陡的地方和水边是石头
      n = bumped(bumped(n, vWorld*.021, 3.5), vWorld*.13, .9);
      glow += vec3(.5, .52, .54)*uHorizon*smoothstep(2.6, .4, vWorld.y + 3.*(s.b - .5));                                    // 水边一圈白浪
    }`,
  });

  // ---- 灯塔和小镇
  const kit = createKit(three);
  const foot = CENTER[1] + heightAt(CAPE_X, CAPE_Z);
  const tall = LAMP[1] - foot;
  const [white, red] = [hex('#ece6d8'), hex('#b3261a')];
  for (let i = 0; i < 5; i += 1) kit.put(new three.CylinderGeometry(mix(6.4, 4.2, (i + 1) / 5), mix(6.4, 4.2, i / 5), (tall - 4) / 5, 32), i % 2 ? red : white, 0.6, [LAMP[0], foot + ((tall - 4) / 5) * (i + 0.5), LAMP[2]]);
  kit.put(new three.CylinderGeometry(6.6, 6, 1.2, 32), hex('#24272b'), 0.6, [LAMP[0], LAMP[1] - 3.6, LAMP[2]]);
  kit.put(new three.ConeGeometry(4.6, 3.6, 32), red, 0.5, [LAMP[0], LAMP[1] + 5, LAMP[2]]);
  const random = ((n: number) => () => { n = (n * 16807) % 2147483647; return n / 2147483647; })(71);
  const homes: V3[] = [];
  for (let i = 0; i < 1500 && homes.length < 54; i += 1) {
    const [x, z] = [mix(-120, 420, random()), mix(260, 620, random())];
    const y = heightAt(x, z);
    if (y < 7 || y > 46) continue;
    homes.push([CENTER[0] + x, y, CENTER[2] + z]);
    const [w, h, d] = [mix(10, 17, random()), mix(7, 12, random()), mix(9, 13, random())], turn = random() * 0.8;
    kit.put(new three.BoxGeometry(w, h + 6, d), hex(['#d8cbb2', '#c9b79a', '#b8a58e'][i % 3]!), 0.85, [CENTER[0] + x, y + h / 2 - 3, CENTER[2] + z], [0, turn, 0]);
    kit.put(new three.ConeGeometry(0.74, 1, 4, 1).rotateY(Math.PI / 4), hex(['#7a3524', '#5c3a30'][i % 2]!), 0.85, [CENTER[0] + x, y + h + 2, CENTER[2] + z], [0, turn, 0], [w, 5, d]);
  }
  const town = createSolids(stage, {geometry: kit.done(), color: [1, 1, 1]});
  town.commit();
  const bulb = {uFlash: {value: 0}};
  const glass = createSolids(stage, {geometry: new three.CylinderGeometry(3, 3, 5, 24), color: [0.1, 0.1, 0.1], uniforms: bulb, declare: 'uniform float uFlash;', surface: 'glow += vec3(1., .84, .56)*(5. + 500.*uFlash);'});
  glass.place(0, LAMP);
  glass.commit();
  const lights = createPoints(stage, {count: homes.length, color: [2.6, 1.35, 0.45], size: 13, drift: 0, place: i => { const at = add(homes[i]!, [0, 5, 6]); return {from: at, to: at}; }});

  const flare = createPoints(stage, {count: 1, color: [4, 3.1, 1.9], size: 340, drift: 0, place: () => ({from: LAMP, to: LAMP})});   // 正对着你的那一下晃眼

  // ---- 那束光：一条始终朝着镜头的窄带，越远越宽、越淡
  const uniforms = {...stage.air.uniforms, uFrom: {value: new three.Vector3(...LAMP)}, uWay: {value: new three.Vector3()}, uBright: {value: 0}};
  const strip = new three.PlaneGeometry(1, 2, 60, 1);
  const material = new three.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, side: three.DoubleSide, blending: three.AdditiveBlending,
    vertexShader: /* glsl */ `
      uniform vec3 uFrom; uniform vec3 uWay; varying vec2 vAt;
      void main(){
        vAt = vec2(position.x + .5, position.y);
        vec3 p = uFrom + uWay*vAt.x*2600.;
        p += normalize(cross(uWay, p - cameraPosition))*vAt.y*(4. + 190.*vAt.x);
        gl_Position = projectionMatrix*viewMatrix*vec4(p, 1.);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uBright; varying vec2 vAt;
      void main(){ gl_FragColor = vec4(vec3(1., .8, .5)*uBright*exp(-vAt.y*vAt.y*5.)*(1. - smoothstep(.9, 1., abs(vAt.y)))*pow(max(1. - vAt.x, 0.), 1.6)/(.12 + vAt.x*1.4), 1.); }`,
  });
  const ray = new three.Mesh(strip, material);
  ray.frustumCulled = false;
  return {
    objects: [ground.mesh, town.mesh, glass.mesh, ray], front: [lights.points, flare.points],
    /** angle 是灯转到哪，0 正对着船来的方向；clear 是看得多清楚，open 是中间有没有云挡着 */
    update(angle: number, flash: number, clear: number, height: number, open: number) {
      ground.place(0, clear > 0 ? CENTER : add(CENTER, [0, -900, 0]));   // 贴着水的时候雾里只透得出灯，岛先沉在海底。不用 visible 藏：头一次露面才备料，播到那里会卡一下
      ground.commit();
      bulb.uFlash.value = flash;
      uniforms.uWay.value.set(Math.sin(angle), -0.02, Math.cos(angle)).normalize();
      uniforms.uBright.value = 0.55 * clear;
      lights.update({travel: 0, alpha: clear * open, height});
      flare.update({travel: 0, alpha: flash * open, height});
    },
    dispose() { for (const part of [ground, town, glass, lights, flare, strip, material]) part.dispose(); },
  };
}
