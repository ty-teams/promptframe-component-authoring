/**
 * 跨很多倍的连续镜头：从桌上一件东西拉到整颗星球，或者一层套一层地往里钻。
 *
 * 普通机位在这里会出三个毛病：近处一闪而过、远处拖不动；数字大到存不准，画面发抖；雾、影子、远近裁切全要跟着改。
 * 所以反过来做：镜头几乎不动，由世界缩放来迎它。世界装进 Group，每帧交给 place 摆好，别的零件照常用。
 *
 *   createLogRig   一个世界，远近按倍数走
 *   createNest     许多小世界，一个装在另一个里面
 *
 * 物体表面的花纹用 ownNoise、ownBump 写，好几块连成一片用 homeNoise、homeBump（见 solids.ts），才会贴在东西上跟着一起缩放。
 */
import type * as THREE from 'three';
import {add, curve, curve3, scale, type V3} from './maths';
import {DRIFT, filled, keyTimes, pauses, tilted, type Timeline} from './timeline';
import type {CameraKey, CameraPose, Framing} from './types';

const less = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

/**
 * 远近按倍数走的机位表，写法和 createRig 一样，坐标照真实大小写：eye: [0, 4e5, 9e5] 就是九百公里外。
 *
 *   const rig = createLogRig(timeline, camera);
 *   createPath 里：cameraAt: rig.cameraAt      update 里：rig.place(t, everything)
 *
 * 摆好以后，看着的那一点在原点，镜头离它永远是 1。影子的 reach、空气的 haze 都按这个大小写。
 */
export function createLogRig(timeline: Timeline, table: CameraKey[]) {
  const keys = filled(table), {rows, at, pace} = pauses(keyTimes(timeline, keys, '机位表'), keys, timeline.total);
  const line = (values: number[]) => { const go = curve(at, values); return (t: number) => go(pace(t)); }, line3 = (values: V3[]) => { const go = curve3(at, values); return (t: number) => go(pace(t)); };
  const away = keys.map(key => less(key.eye, key.look)), log = away.map(v => Math.log(Math.hypot(...v)));
  const far = line(rows.map(({key, late}) => log[key]! + Math.sign(log[key]! - (log[key - 1] ?? log[key]!)) * DRIFT * late));
  const side = line3(rows.map(({key}) => scale(away[key]!, 1 / Math.hypot(...away[key]!))));
  const look = line3(rows.map(({key}) => keys[key]!.look));
  const fov = line(rows.map(({key}) => keys[key]!.fov));
  const roll = line(rows.map(({key}) => keys[key]!.roll ?? 0));
  /** 这一刻镜头离看着的那一点有多远，真实大小 */
  const distanceAt = (t: number) => Math.exp(far(t));
  return {
    distanceAt,
    cameraAt(t: number, seenFrom = t): CameraPose {
      const small = 1 / distanceAt(seenFrom);
      const toward = side(t);
      const target = scale(less(look(t), look(seenFrom)), small);
      const eye = add(target, scale(toward, (distanceAt(t) * small) / Math.hypot(...toward)));
      return {eye, look: target, up: tilted(eye, target, roll(t)), fov: fov(t)};
    },
    place(t: number, group: THREE.Object3D) {
      const small = 1 / distanceAt(t);
      group.scale.setScalar(small);
      group.position.set(...scale(look(t), -small));
    },
  };
}

/**
 * 一层套一层。每个小世界单独装进一个 Group，都按差不多的大小搭（半径 1 左右），里面留一处放下一层。
 *
 *   const nest = createNest({size: .25, turn: 12, holes: [[.1, 0, -.2], [-.2, .1, 0]],
 *     depthAt: curve([0, 6, 8], [0, 4, 4]), camera: () => ({eye: [0, .1, .9], look: [0, 0, 0], fov: 40})});
 *   createPath 里：cameraAt: nest.cameraAt      update 里：groups.forEach((group, i) => nest.place(t, group, i))
 *
 * depthAt 走到 3，就是第 3 层正好摆成原大、摆正。各层共用一个「最深处」，镜头一直朝它去，所以换层没有接缝，速度也不会断。
 */
export function createNest(input: {
  /** 下一层是这一层的几分之一，0.2 到 0.4 */
  size: number;
  /** 每深一层，绕视线转多少度 */
  turn?: number;
  /** 第 i 层把下一层放在自己的哪里。最后一层写镜头最后看着的那一点 */
  holes: V3[];
  depthAt(t: number): number;
  /** 原点是最深处，也就是正要去的那一层的中间。手持感、绕着看都写在这里 */
  camera(t: number): Framing;
}) {
  const {size, holes, depthAt} = input;
  const turn = ((input.turn ?? 0) * Math.PI) / 180;
  const shrink = (v: V3, layers: number): V3 => {
    const s = size ** layers;
    const [c, n] = [Math.cos(turn * layers) * s, Math.sin(turn * layers) * s];
    return [v[0] * c - v[1] * n, v[0] * n + v[1] * c, v[2] * s];
  };
  /** 最深处在第 i 层坐标里的位置：从最里面一层往外推 */
  const pins: V3[] = [...holes];
  for (let i = holes.length - 2; i >= 0; i -= 1) pins[i] = add(holes[i]!, shrink(pins[i + 1]!, 1));
  return {
    depthAt,
    cameraAt(t: number, seenFrom = t): CameraPose {
      const {eye, look, fov, up = [0, 1, 0]} = input.camera(t);
      const layers = depthAt(t) - depthAt(seenFrom);
      return {eye: shrink(eye, layers), look: shrink(look, layers), up: shrink(up, layers), fov};
    },
    /** 摆好第 layer 层。已经穿过去的和还小得看不见的会藏起来 */
    place(t: number, group: THREE.Object3D, layer: number) {
      const layers = layer - depthAt(t);
      group.visible = layers > -1.6 && size ** layers > 0.002;
      group.scale.setScalar(size ** layers);
      group.rotation.set(0, 0, turn * layers);
      group.position.set(...scale(shrink(pins[layer]!, layers), -1));
    },
  };
}
