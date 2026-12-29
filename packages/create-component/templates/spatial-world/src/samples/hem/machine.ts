/** 一台黑漆的老缝纫机，只做桌面以上：底板被布盖着，看得见立柱、横臂、机头、针和压脚。单位是厘米，针尖扎下去的地方是原点，人坐在 +z 那边 */
import type * as THREE from 'three';
import type {V3} from '../../stage/maths';
import {createSolids} from '../../stage/solids';
import type {Stage} from '../../stage/types';
import {createWorkshop, skins} from '../../stage/workshop';

export function createMachine(stage: Stage, red: V3) {
  const {three} = stage, group = new three.Group(), shop = createWorkshop(stage, {size: 30});
  const [black, steel, gold] = [{...skins.paint([0.012, 0.012, 0.014]), rough: 0.2}, {...skins.steel([0.62, 0.61, 0.59]), rough: 0.3, kind: 0}, skins.brass()];
  // 立柱往上收，拐进横臂；横臂中间细，到机头又鼓起来
  shop.loft([{at: [24, 0, 0], wide: 11, tall: 9, square: 3}, {at: [24, 4, 0], wide: 8.4, tall: 7.4, square: 2.6}, {at: [24, 11, 0], wide: 7, tall: 6.4}, {at: [24, 17, 0], wide: 7.4, tall: 6.8}, {at: [23.6, 21, 0], wide: 7.6, tall: 7}, {at: [23.2, 24, 0], wide: 5.6, tall: 5.4}], black);
  shop.loft([{at: [27.2, 19.6, 0], wide: 5.4, tall: 6}, {at: [24, 19.8, 0], wide: 6.8, tall: 8.2}, {at: [18, 20, 0], wide: 6, tall: 7}, {at: [10, 20.4, 0], wide: 5.2, tall: 5.6}, {at: [4, 20.2, 0], wide: 5.4, tall: 6.4}, {at: [1, 19.6, 0], wide: 5.6, tall: 8, square: 2.6}, {at: [-2.2, 19.4, 0], wide: 5.4, tall: 8.2, square: 3}, {at: [-3, 19.4, 0], wide: 4.6, tall: 7.2, square: 3}], black);
  shop.box([5, 9.5, 5.2], black, {at: [-0.3, 14.8, 0]});
  shop.box([0.35, 11, 4], steel, {at: [-3, 15.6, 0]});                                                                // 机头侧面的亮盖板
  shop.turned([[3.1, 0], [3.1, 0.5], [2.6, 0.9]], gold, {at: [24, 13, 3.4], up: [0, 0, 1]});                       // 立柱上的铭牌
  for (const y of [22.9, 17.4]) shop.tube([[3.6, y, 2.66], [9, y + (y > 20 ? -0.2 : 0.7), 2.52], [18, y + (y > 20 ? 0 : 0.2), 2.86]], 0.07, gold);   // 横臂上两道金线
  shop.turned([[0.25, 0], [0.25, 5.4]], steel, {at: [9, 23, 0]});                                                     // 插线轴的杆
  shop.turned([[1.5, 0], [1.5, 0.35], [0.7, 0.36]], skins.wood([0.42, 0.24, 0.11]), {at: [9, 23.2, 0]}); shop.turned([[1.5, 0], [1.5, 0.35]], skins.wood([0.42, 0.24, 0.11]), {at: [9, 27, 0]});
  shop.turned([[1.25, 0], [1.32, 0.5], [1.32, 2.9], [1.25, 3.4]], skins.cloth(red), {at: [9, 23.6, 0]});              // 一轴红线
  shop.turned([[0.32, 0], [0.32, 8.4]], steel, {at: [0, 2.6, 1.05]});                                                 // 压脚杆
  shop.box([0.9, 1.1, 0.8], steel, {at: [0, 2.7, 1]});
  shop.box([0.36, 0.28, 2.5], steel, {at: [-0.42, 0.28, 0.35]}); shop.box([0.36, 0.28, 2.5], steel, {at: [0.42, 0.28, 0.35]}); shop.box([1.2, 0.3, 1.1], steel, {at: [0, 0.45, 1.15]});   // 压脚两根趾，中间过针
  shop.box([0.7, 2.2, 0.5], steel, {at: [0, 1.5, 1.25]});
  shop.turned([[0.62, 0], [0.62, 0.6]], steel, {at: [0.5, 2.8, 1], up: [1, 0, 0]});
  const frame = shop.build({wear: 0.12, grime: 0.15, dust: 0});
  shop.turned([[0.3, 0], [0.3, 7]], steel, {at: [0, 4.6, 0]}); shop.turned([[0.5, 0], [0.5, 1.2]], steel, {at: [0, 4, 0]}); shop.turned([[0.012, 0], [0.07, 0.7], [0.075, 3.8], [0.11, 4.6]], steel, {at: [0, 0, 0]});
  const bar = shop.build({wear: 0, grime: 0, dust: 0});
  shop.turned([[4.6, -0.9], [6.2, -0.8], [6.5, 0], [6.2, 0.8], [4.6, 0.9], [4.4, 0], [4.6, -0.9]], black, {up: [1, 0, 0]}); shop.turned([[1.6, -1], [1.6, 1.2]], steel, {up: [1, 0, 0]});
  for (let k = 0; k < 5; k += 1) { const a = (k / 5) * 2 * Math.PI; shop.tube([[0, Math.cos(a) * 1.2, Math.sin(a) * 1.2], [0, Math.cos(a + 0.35) * 3.2, Math.sin(a + 0.35) * 3.2], [0, Math.cos(a) * 5, Math.sin(a) * 5]], [0.55, 0.4], black); }
  const wheel = shop.build({wear: 0.1, grime: 0.1, dust: 0});
  shop.tube([[0, 0, 0], [0, 2.6, 0.4], [0, 3.6, 1.5]], [0.22, 0.16], steel); const lever = shop.build({wear: 0, grime: 0, dust: 0});
  // 线：线轴、挑线杆、顺着机头下来、穿过针眼
  const THREAD = 60, curveOf = (y: number, lift: number) => new three.CatmullRomCurve3([[9.2, 25.2, 1.3], [3.4, 24, 2.9], [0.6, 19.2 + lift, 3.5], [0.5, 15.2, 3], [0.62, 12.6, 2.9], [0.3, 9.4, 1.4], [0.14, 5 + y, 0.5], [0.04, 0.75 + y, 0.09]].map(p => new three.Vector3(...(p as V3))), false, 'centripetal');
  const line = new three.TubeGeometry(curveOf(0, 0), THREAD, 0.042, 8), thread = createSolids(stage, {geometry: line, color: red, roughness: 0.8});
  const parts = [frame, bar, wheel, lever, thread];
  thread.place(0, [0, 0, 0]);
  group.add(...parts.map(one => one.mesh));
  frame.place(0, [0, 0, 0]); frame.commit();
  return {
    group, parts, dispose() { for (const one of parts) one.dispose(); },
    /** beat 是缝到第几针，整数是针刚扎到底 */
    run(beat: number) {
      const up = 1.5 * (1 - Math.cos(beat * 2 * Math.PI)), lift = 2.2 * Math.sin(beat * 2 * Math.PI + 0.6);
      bar.place(0, [0, up - 0.35, 0]); bar.commit(); wheel.place(0, [29.6, 19.6, 0], [1, 1, 1], [-beat * 2 * Math.PI, 0, 0]); wheel.commit(); lever.place(0, [0.6, 17 + lift, 2], [1, 1, 1], [0.1 * lift, 0, 0]); lever.commit();
      const next = new three.TubeGeometry(curveOf(up - 0.35, lift), THREAD, 0.042, 8); for (const name of ['position', 'normal']) { const to = line.getAttribute(name) as THREE.BufferAttribute; to.copy(next.getAttribute(name) as THREE.BufferAttribute); to.needsUpdate = true; } next.dispose();
    },
  };
}
