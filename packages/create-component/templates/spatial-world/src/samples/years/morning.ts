/**
 * 晨雾散开，山坡上一排风车慢慢转。
 * 开头几乎全白，前一幕的白纸才化得进来：雾先厚得什么都看不见，不到两秒就薄下去，草、近处的风车、远处的风车依次露出来。
 * 风车从右边近处一路排到左边远处，最近的一台也看得见整台；裁掉头的风车只剩几根柱子。
 */
import {grades} from '../../stage/cinema';
import {createGrass} from '../../stage/grass';
import {hex, mix, mix3, seededRandom, softEase, type V3} from '../../stage/maths';
import type {Gate, Scene} from '../../stage/scenes';
import {createSky} from '../../stage/sky';
import {createShadow, createSolids} from '../../stage/solids';
import {createRig, follow, sunAt} from '../../stage/timeline';
import {createWorkshop, skins} from '../../stage/workshop';

/** 地一起一伏，越远抬得越高 */
const ground = (x: number, z: number) => 1.5 * Math.sin(x * 0.034 + 0.9) * Math.cos(z * 0.03 + 0.5) + 0.22 * Math.sin(x * 0.17 + z * 0.12) + 5 * softEase(20, 120, -z);
/** 风车站在哪，米：[左右, 前后]；一起朝着风来的那边，转过去 YAW */
const MILLS: [number, number][] = [[25, -76], [7, -108], [-14, -142], [-40, -178], [-74, -212], [-114, -246]];
const TALL = 24, BLADE = 11, TURNS = 0.2, YAW = 0.45;

const EYE: V3 = [-1.2, ground(-1.2, 9) + 1.5, 9], LOOK: V3 = [3, 8.2, -34], FOV = 26, AWAY = 0.4;
const way = LOOK.map((v, i) => v - EYE[i]!) as V3, long = Math.hypot(...way), ahead = way.map(v => v / long) as V3;
/** 前一幕的白纸在这里是哪一块：正对着开头的镜头，刚好铺满 */
export const DOOR: Gate['to'] = {at: EYE.map((v, i) => v + ahead[i]! * AWAY) as V3, face: ahead.map(v => -v) as V3, high: 2 * AWAY * Math.tan((FOV * Math.PI) / 360) * 1.07};

/** 雾先浓后淡；WHITE 是雾的白，要和前一幕的纸一样白，不然像走进一片灰 */
const HAZE = [0.9, 0.0016] as const, WHITE: V3 = [1.72, 1.68, 1.58], SUN = sunAt(24, -80);
export const morning: Scene = {
  beats: [{id: 'morning', seconds: 4.6, label: '雾散开，一排风车在转'}],
  createPath: timeline => {
    const at = timeline.when('morning');
    return {
      cameraAt: follow(timeline, createRig(timeline, [
        {beat: 'morning', at: 0, eye: EYE, look: LOOK, fov: FOV},
        {beat: 'morning', at: 1.15, eye: [1.6, EYE[1] + 1.9, 3], look: [2, 9.4, -40], fov: 34},
      ]), () => [0, 0, 0]),
      lightAt(t) {
        const clear = softEase(at - 1.4, at + 1, t);
        return {
          sun: SUN, sunColor: mix3([1.6, 1.5, 1.3], [4.9, 4.1, 3], clear), zenith: mix3(WHITE, [0.1, 0.28, 0.82], clear), mid: mix3(WHITE, [0.42, 0.68, 1.06], clear), horizon: mix3(WHITE, [1.12, 1.06, 0.92], clear), glow: mix3([0, 0, 0], [0.4, 0.3, 0.17], clear), fog: mix(0.05, 0.002, clear),
          shade: [0.46, 0.56, 0.74], bounce: [0.2, 0.3, 0.08], air: {haze: Math.exp(mix(Math.log(HAZE[0]), Math.log(HAZE[1]), clear))},
        };
      },
    };
  },
  air: {haze: HAZE[1], veil: 0.35, disc: 0.4, stars: 0},
  grade: {...grades.day, exposure: 0.86, vignette: 0.1},
  build(stage) {
    const {three} = stage, sky = createSky(three, stage.noise, stage.air), random = seededRandom(stage.seed + 5);
    const grass = createGrass(stage, {center: [0, ground(0, 0), -3], near: 8, reach: 70, height: 0.3, blades: 90000, thick: 0.6, shade: 0.35, color: hex('#86b545'), dry: hex('#c6c069'), much: 0.25, frost: 0, soil: [0.2, 0.27, 0.075], ground, wind: {way: [1, 0.2], calm: 0.35, speed: 7, gusts: [{when: 1, strong: 0.35}, {when: 4, strong: 0.45}]}});
    const shop = createWorkshop(stage, {size: 8}), paint = skins.plain(hex('#f4f3ef'), 0.45);
    shop.turned([[0.95, 0], [0.62, TALL * 0.6], [0.45, TALL]], paint);
    shop.box([1.1, 1.1, 2.8], paint, {at: [0, TALL + 0.45, 0.5]});
    const towers = shop.build({count: MILLS.length, wear: 0, grime: 0.1});
    // 叶片：根上宽、尖上窄，转轴在原点
    const leaf = new three.BoxGeometry(1, BLADE, 0.16, 1, 12, 1).translate(0, BLADE / 2, 0), place = leaf.getAttribute('position');
    for (let i = 0; i < place.count; i += 1) { const u = place.getY(i) / BLADE; place.setX(i, place.getX(i) * (u < 0.12 ? 0.55 : mix(1.15, 0.22, u)) + 0.18); }
    leaf.computeVertexNormals();
    const blades = createSolids(stage, {geometry: leaf, count: MILLS.length * 3, color: hex('#f4f3ef'), roughness: 0.45}), late = MILLS.map(() => random() * 6);
    MILLS.forEach(([x, z], i) => towers.place(i, [x, ground(x, z) - 0.3, z], [1, 1, 1], [0, YAW, 0]));
    towers.commit();
    const shadow = createShadow(stage, [towers, blades], {center: [-10, 4, -90], reach: 110, size: 3072, soft: 0.02});
    shadow.cover(towers, blades, grass);
    const parts = [sky, grass, towers, blades, shadow];
    return {
      objects: [shadow.mesh, sky.mesh, ...grass.meshes, towers.mesh, blades.mesh],
      update(_, t) {
        MILLS.forEach(([x, z], i) => { for (let k = 0; k < 3; k += 1) blades.place(i * 3 + k, [x + 2.05 * Math.sin(YAW), ground(x, z) - 0.3 + TALL + 0.45, z + 2.05 * Math.cos(YAW)], [1, 1, 1], [0, YAW, -(t * TURNS + late[i]! / 6 + k / 3) * Math.PI * 2]); });
        blades.commit();
        shadow.refresh();
      },
      dispose() { for (const part of parts) part.dispose(); },
    };
  },
  sound: {
    spaces: [{from: ['morning', 0], kind: 'field'}],
    layers: [{kind: 'breeze', from: ['morning', 0, -0.8], to: ['morning', 1], gain: [0.1, 0.5]}, {kind: 'grass', from: ['morning', 0, -0.4], to: ['morning', 1], gain: [0.05, 0.3]}, {kind: 'birds', from: ['morning', 0.2], to: ['morning', 1], gain: [0.05, 0.4]}],
  },
};
