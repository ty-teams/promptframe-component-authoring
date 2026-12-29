/**
 * 一镜到底：一个镜头从头走到尾，跟着骑兵绕战场一整圈。两样东西可以单独拿走：
 *   createTake   一张机位表连成一条线，眼睛、看哪、焦距不同时起步、不同时到
 *   createRoute  一队木块沿一条线一步一步走，走到哪、朝哪都算好，铅笔线也照它画
 *
 * 镜头怎么走，为什么：
 *   - 只绕一个方向：南边看阵 → 西边跟上骑兵 → 北边到罗马人背后 → 东边升高 → 回到南边看合围。一路顺着同一个弯，观众不会丢方向。
 *   - 走是为了去看下一件事，到了就停（hold）。木块在停的时候挪，镜头在挪完以后走，两样不抢。
 *   - 先看过去，人再过去，最后才推近：看哪早 0.35 秒，焦距晚 0.3 秒。三样一起动一起停，就像机械臂。
 *   - 最后从高处直接落进圈里。同一片地方，刚才挤满了人，现在只剩空格。
 */
import {curve, curve3, type V3} from '../../stage/maths';
import {createRig, type Timeline} from '../../stage/timeline';
import type {CameraKey, CameraPose} from '../../stage/types';

/** blur 是这一站虚多少，0 全清楚。贴着桌面才虚，像真的微距 */
export type Stop = CameraKey & {blur?: number};

export function createTake(timeline: Timeline, stops: Stop[], {first = 0.35, last = 0.3} = {}) {
  // rush：最后 1.6 秒才收住。木块一步一停，镜头也要收得干脆
  const rig = createRig(timeline, stops.map(one => ({...one, rush: true}))), end = timeline.total;
  const blur = curve(stops.map(one => timeline.when(one.beat, one.at, one.later)), stops.map(one => one.blur ?? 0));
  return {
    cameraAt: (t: number): CameraPose => ({eye: rig(t).eye, look: rig(Math.min(end, t + first)).look, fov: rig(Math.max(0, t - last)).fov, up: [0, 1, 0]}),
    blurAt: (t: number) => Math.max(0, blur(t)),
  };
}

/** points 是地上的一条线 [x, z]。at(s) 是沿线走了 s 那么远在哪、朝哪；side 是往右偏多少 */
export function createRoute(points: [number, number][]) {
  const far = points.reduce<number[]>((list, p, i) => [...list, i ? list[i - 1]! + Math.hypot(p[0] - points[i - 1]![0], p[1] - points[i - 1]![1]) : 0], []);
  const line = curve3(far, points.map(([x, z]): V3 => [x, 0, z])), long = far[far.length - 1]!;
  return {
    long, points,
    at(s: number, side = 0) {
      const [a, b] = [line(Math.max(0, s - 0.05)), line(Math.min(long, s + 0.05))], [x, , z] = line(Math.max(0, Math.min(long, s)));
      const [dx, dz] = [b[0] - a[0], b[2] - a[2]], size = Math.hypot(dx, dz) || 1;
      return {x: x - (dz / size) * side, z: z + (dx / size) * side, turn: Math.atan2(-dx, -dz)};
    },
  };
}
