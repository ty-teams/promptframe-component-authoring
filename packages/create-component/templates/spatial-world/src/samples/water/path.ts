/**
 * 水滴走过的路，和每个瞬间各样东西演到哪一步。全部只由时间决定。
 * 时长、机位和颜色在 story.ts，这里只写「怎么动」。
 */
import {add, clamp01, ease, mix, mix3, softEase, type V3} from '../../stage/maths';
import {createDaylight, createRig, follow, smoothed, type Timeline} from '../../stage/timeline';
import type {CameraPose, Path} from '../../stage/types';
import {riverRoute} from './river';
import {camera, light, PLACES, RIDE, SUN_AZIMUTH} from './story';

export const DROP_RADIUS = 0.062;
export type WaterPath = ReturnType<typeof createPath>;

export function createPath(timeline: Timeline) {
  const {start, seconds, total, when} = timeline;

  // ------------------------------------------------------------ 主角水滴走过的路
  const impact = when('ripple');
  const flowStart = when('contour', 0.8);
  const flowEnd = when('sea', 0.16);
  const liftStart = when('rise', 0.06);
  const liftEnd = when('home', 0.4);
  /** 沿河走了多远。前 22% 加速、后 26% 减速，中间匀速，比整段缓动更像被水带着走 */
  const travelled = (t: number) => {
    const u = clamp01((t - flowStart) / (flowEnd - flowStart));
    const a = 0.22;
    const b = 0.26;
    const top = 1 / (1 - a / 2 - b / 2);
    let s: number;
    if (u < a) s = (top * u * u) / (2 * a);
    else if (u < 1 - b) s = top * (u - a / 2);
    else s = 1 - (top * (1 - u) * (1 - u)) / (2 * b);
    return s * riverRoute.length;
  };
  const lift = (t: number) => softEase(liftStart, liftEnd, t);

  const dropAt = (t: number): V3 => {
    if (t < when('fall')) {
      // 成形时在气流里轻轻晃
      const calm = 1 - ease(when('fall') - 0.5, when('fall'), t);
      return add(PLACES.cloud, [0.012 * Math.sin(t * 1.7) * calm, 0.014 * Math.sin(t * 2.3) * calm, 0]);
    }
    // 先慢后快。指数 2.1 比真实自由落体略温和，观众来得及看清脱离的一刻
    if (t < impact) return mix3(PLACES.cloud, PLACES.lake, Math.pow((t - when('fall')) / seconds.fall!, 2.1));
    if (t < liftStart) {
      const at = riverRoute.at(travelled(t));
      // 落水后先被弹起一下再落回水面，之后半浮在水上随波起伏
      const bounce = (t - impact - 0.16) / 0.78;
      const hop = bounce > 0 && bounce < 1 ? 0.34 * 4 * bounce * (1 - bounce) : 0;
      const bob = 0.012 * Math.sin(t * 5.1) * ease(impact + 1, impact + 2, t);
      return [at[0], hop + bob, at[2]];
    }
    return mix3(PLACES.sea, PLACES.homeCloud, lift(t));
  };

  /** 水滴大小：成形时长大；到了海里化进水中；收尾再长出一颗 */
  const dropSize = (t: number) => {
    if (t < when('fall')) return softEase(when('birth', 0.16), when('birth', 0.72), t);
    if (t < impact) return 1;
    const dissolve = 1 - ease(when('sea', 0.1), when('sea', 0.3), t);
    if (t < liftStart) return mix(1, 1.35, ease(flowStart, flowStart + 1, t)) * dissolve;
    return softEase(when('home', 0.42), when('home', 0.95), t);
  };
  /** 水滴的形状：成形时晃动，脱离时拉长，下落时被风压扁，落水时瞬间摊平 */
  const dropStretch = (t: number) => {
    const fall = when('fall');
    if (t < fall) return 1 + 0.05 * Math.sin(t * 7) * (1 - (t / fall) ** 2);
    if (t < impact) {
      const age = t - fall;
      return 1 + 0.22 * Math.exp(-(((age - 0.55) / 0.35) ** 2)) - 0.1 * Math.min(1, age / 2.5) + 0.05 * Math.sin(age * 11) * Math.exp(-age * 0.8);
    }
    const age = t - impact;
    return 1 - 0.75 * Math.exp(-(((age - 0.08) / 0.09) ** 2)) + 0.16 * Math.sin(age * 13) * Math.exp(-age * 2.2);
  };

  // ------------------------------------------------------------ 镜头：平时跟着水滴，贴水飞行时骑在河道上
  const following = follow(timeline, createRig(timeline, camera), dropAt);
  const ride = (t: number) =>
    softEase(when('contour', 0.8), when('river', 0.16), t) * (1 - softEase(when('river', 0.8), when('sea', 0.14), t));
  const cameraAt = (t: number): CameraPose => {
    const pose = following(t);
    const weight = ride(t);
    if (weight === 0) return pose;
    const s = travelled(t);
    const eye = add(riverRoute.at(s - RIDE.behind), [0, RIDE.height + 0.02 * Math.sin(t * 1.9), 0]);
    const look = add(riverRoute.at(s + RIDE.ahead), [0, RIDE.lookHeight, 0]);
    // 过弯侧倾：看前面的路往哪边拐
    const turn = riverRoute.at(s + 5)[0] - 2 * riverRoute.at(s + 1)[0] + riverRoute.at(s - 3)[0];
    return {
      eye: mix3(pose.eye, eye, weight), look: mix3(pose.look, look, weight),
      up: [turn * RIDE.bank * weight, 1, 0], fov: mix(pose.fov, RIDE.fov, weight),
    };
  };

  // ------------------------------------------------------------ 第一处交接：涟漪 → 等高线 → 山
  const growEnd = when('contour', 0.86);
  /**
   * front 是涟漪的前沿走了多远，山只在前沿扫过的地方长出来。坠落时看到的是完整的山河，所以落水之前给一个很大的值。
   * 落水前湖岸先往外退走（drown），等画面和倒影里都没有山了，再换成 0 重新长。
   */
  const swap = impact + 0.12;
  const landAt = (t: number) => {
    const age = t - impact;
    if (t < swap) {
      const u = clamp01((t - (impact - 0.5)) / (swap - (impact - 0.5)));
      return {front: 400, material: 400, line: 0, ring: 0, age, drown: u > 0 ? 3 * Math.pow(60, u) : 0};
    }
    const u = clamp01((t - when('contour', 0.02)) / (growEnd - when('contour', 0.02)));
    return {
      drown: 0,
      /** 线从圆变成等高线、地面隆起的前沿 */
      front: 95 * Math.pow(u, 1.9) + 300 * ease(growEnd, growEnd + 1.5, t),
      /** 岩石、草、雪显出来的前沿，比隆起晚一拍 */
      material: 110 * Math.pow(clamp01((t - when('contour', 0.4)) / (when('river', 0.02) - when('contour', 0.4))), 1.6),
      /** 线的亮度：先是水面反光，慢慢成为发亮的线，山长好后隐去 */
      line: ease(impact + 0.25, when('contour', 0.12), t) * (1 - ease(when('contour', 0.78), when('river', 0.1), t)),
      /** 涟漪往外走了多少圈。越走越慢，最后停住，才能接成静止的等高线 */
      ring: age <= 0 ? 0 : 10.4 * Math.tanh(age * 0.6),
      age,
    };
  };

  // ------------------------------------------------------------ 云：收尾用的是开场那片云的同一份形状
  const cloudAt = (t: number) => {
    const closing = t >= when('sea', 0.5);
    return {
      center: closing ? PLACES.homeCloud : PLACES.cloud,
      // 漂移时间在镜头离开云的时候重新起算，结尾才能对上开场
      drift: closing ? t - total + when('birth', 0.85) : t,
      grow: closing ? softEase(when('rise', 0.3), when('home', 0.3), t) : 1,
      visible: t < impact + 0.05 || t > when('rise', 0.3),
    };
  };

  return {
    timeline, start, when, total, impact, liftStart,
    subjectAt: dropAt, cameraAt, lightAt: createDaylight(timeline, light, SUN_AZIMUTH), dropAt, dropSize, dropStretch, travelled, lift, landAt, cloudAt,
    /** 镜头跟的平滑位置，光点也跟着它 */
    smoothAt: smoothed(dropAt, total),
    /** 字：读之前浮出来，蒸腾时散掉 */
    words: (t: number) => ({show: ease(when('river', 0.96), when('sea', 0.3), t), dissolve: ease(when('sea', 0.93), when('rise', 0.34), t)}),
    /** 蒸腾光点出现的程度 */
    vapor: (t: number) => ease(when('sea', 0.8), when('rise', 0.2), t),
    /** 云里的水汽往水滴聚拢：开场一次，收尾再来一次 */
    gather: (t: number) => t < when('fall')
      ? {progress: t / when('birth', 0.72), center: PLACES.cloud, alpha: 1 - ease(when('birth', 0.6), when('birth', 0.85), t)}
      : {progress: (t - when('home', 0.2)) / (when('home', 0.95) - when('home', 0.2)), center: PLACES.homeCloud,
        alpha: ease(when('home', 0.05), when('home', 0.35), t) * (1 - ease(when('home', 0.8), when('home', 1), t))},
  } satisfies Path & Record<string, unknown>;
}
