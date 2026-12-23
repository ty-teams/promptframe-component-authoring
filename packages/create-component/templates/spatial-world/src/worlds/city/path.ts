/** 光走过的路，和楼、灯在每个瞬间演到哪一步。全部只由时间决定。 */
import {curve3, ease, softEase, type V3} from '../../stage/maths';
import {follow, type Timeline} from '../../stage/timeline';
import {FOCUS, HOURS, PLACES} from './story';

export type CityPath = ReturnType<typeof createPath>;

/** 图表第 i 根柱子站在哪、多高 */
export const COLUMN = {gap: 1.9, width: 1.25};
export const columnAt = (i: number): V3 => [(i - (HOURS.length - 1) / 2) * COLUMN.gap, 0, PLACES.plaza[2]];
export const columnHeight = (i: number) => 0.6 + (HOURS[i]! / 100) * 12;

export function createPath(timeline: Timeline) {
  const {when} = timeline;
  const top: V3 = [columnAt(FOCUS)[0], columnHeight(FOCUS) + 0.45, PLACES.plaza[2]];

  // 光的路线：几个地点按时间连起来，速度连续
  const stops: [number, V3][] = [
    [0, PLACES.window],
    [when('window', 0.55), PLACES.window],
    [when('avenue', 0.1), [-0.5, 4.6, -4]],
    [when('avenue', 0.4), [0.1, 1.5, -24]],
    [when('avenue', 0.85), [0, 1.7, -56]],
    [when('gather', 0.45), [0, 9, -78]],
    [when('read', 0), top],
    [when('dawn', 0.02), top],
    [when('dawn', 0.4), [0, 11, -120]],
    [when('dawn', 0.85), [-0.6, 6.4, -150]],
    [when('home', 0.4), PLACES.homeWindow],
    [when('home', 1), PLACES.homeWindow],
  ];
  const route = curve3(stops.map(stop => stop[0]), stops.map(stop => stop[1]));
  /** 飞的时候轻轻飘，停下时几乎不动 */
  const lightAt = (t: number): V3 => {
    const at = route(t);
    const float = 0.05 * (ease(when('window', 0.6), when('avenue', 0.2), t) - ease(when('home', 0), when('home', 0.4), t));
    return [at[0] + Math.sin(t * 1.9) * float, at[1] + Math.sin(t * 2.7) * float, at[2]];
  };

  return {
    timeline,
    subjectAt: lightAt,
    cameraAt: follow(timeline, lightAt),
    /** 楼群走成图表：0 是街区，1 是站好 */
    gather: (t: number) => softEase(when('avenue', 0.92), when('gather', 0.95), t),
    /** 图表身后的楼长回来了多少 */
    regrow: (t: number) => softEase(when('dawn', 0), when('dawn', 0.62), t),
    /** 全城的灯熄了多少，从图表那边往两头传开 */
    lightsOut: (t: number) => ease(when('dawn', -0.05), when('dawn', 0.75), t),
    /** 图表里被点亮的那根 */
    focus: (t: number) => ease(when('gather', 0.92), when('read', 0.12), t) * (1 - ease(when('dawn', 0), when('dawn', 0.35), t)),
    words: (t: number) => ({show: ease(when('gather', 0.88), when('read', 0.2), t), dissolve: ease(when('read', 0.94), when('dawn', 0.3), t)}),
    /** 光有多亮：在窗里时是一盏灯，出来后才亮成一点 */
    glow: (t: number) => 0.25 + 0.75 * ease(when('window', 0.35), when('window', 0.7), t) * (1 - 0.7 * ease(when('home', 0.5), when('home', 0.9), t)),
  };
}
