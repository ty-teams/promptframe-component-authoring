/** 镜头和每样东西演到哪一步。大半时间镜头不动，图表在版面上的位置用像素来定。 */
import {clamp01, ease, mix, mix3, softEase} from '../../stage/maths';
import type {Timeline} from '../../stage/timeline';
import type {CameraPose, Path} from '../../stage/types';
import {after} from './data';

/** 柱子的间隔是 1，一个单位高是 400 元。柱子站在 y = 0，横向居中 */
export const YUAN = 400;
export const barX = (i: number) => i - 49.5;
/** 平面镜头里一个单位占多少像素（按 720 高的版面算），和柱脚在版面上的高度 */
export const PIXELS = 11.2;
const FLOOR = 612;
const FOV = 20;

/** 正对着图表拍：版面中心对准 (x, y)，一个单位占 pixels 个像素 */
const facing = (x: number, y: number, pixels: number): CameraPose => {
  const away = 360 / pixels / Math.tan((FOV * Math.PI) / 360);
  return {eye: [x, y, away], look: [x, y, 0], up: [0, 1, 0], fov: FOV};
};
const CHART = facing(0, (FLOOR - 360) / PIXELS, PIXELS);
/** 站在第 1 个人旁边，往第 100 个人那头看 */
const BESIDE: CameraPose = {eye: [-58, 9, 15], look: [10, 25, -22], up: [0, 1, 0], fov: 58};

export function createPath(timeline: Timeline) {
  const {when} = timeline;
  const frame = (t: number) => Math.round(t * 30) / 30;
  const pages = timeline.story.beats.map(beat => ({id: beat.id, start: frame(when(beat.id))}));
  const pageAt = (t: number) => pages.filter(page => t >= page.start - 1e-4).pop() ?? pages[0]!;
  const topOf = after[99]! / YUAN;

  /** 往上找：先靠过去，再一路上升。中段匀速，刻度从眼前过去才读得清 */
  const climb = (t: number) => {
    const u = clamp01((t - when('tail', 0.14)) / (when('tail', 0.76) - when('tail', 0.14)));
    const soft = 0.25;
    const top = 1 / (1 - soft);
    if (u < soft) return (top * u * u) / (2 * soft);
    if (u > 1 - soft) return 1 - (top * (1 - u) * (1 - u)) / (2 * soft);
    return top * (u - soft / 2);
  };
  const cameraAt = (t: number): CameraPose => {
    const page = pageAt(t);
    const shot = pages.indexOf(page);
    if (page.id === 'tail') {
      const near = softEase(when('tail', 0), when('tail', 0.24), t);
      const pixels = mix(PIXELS, 15, near);
      const x = mix(0, barX(99) - (1010 - 640) / 15, near);
      const y = mix((FLOOR - 360) / pixels, topOf - (360 - 210) / 15, climb(t));
      return {...facing(x, y, pixels), shot};
    }
    if (page.id === 'turn') {
      const u = softEase(when('turn', 0.32), when('turn', 0.72), t);
      return {eye: mix3(CHART.eye, BESIDE.eye, u), look: mix3(CHART.look, BESIDE.look, u), up: [0, 1, 0], fov: mix(FOV, BESIDE.fov, u), shot};
    }
    return {...CHART, shot};
  };

  return {
    timeline, cameraAt, pageAt,
    /** 第 i 根柱子长到了几分之几：从左到右依次冒出来 */
    grown: (i: number, t: number) => ease(when('people', 0.03) + (i / 100) * 1.35, when('people', 0.03) + (i / 100) * 1.35 + 0.28, t),
    /** 平均线从左画到右 */
    line: (t: number) => softEase(when('mean', 0.05), when('mean', 0.2), t),
    /** 平均线以下的人退成灰色 */
    sort: (t: number) => ease(when('mean', 0.26), when('mean', 0.33), t),
    /** 原来的工资抽走，只剩今年涨的那一截落到地上 */
    strip: (t: number) => softEase(when('turn', 0.12), when('turn', 0.32), t),
    /** 柱子有多厚：平面时是一张纸，转起来才有厚度 */
    depth: (t: number) => pageAt(t).id === 'turn' ? softEase(when('turn', 0.32), when('turn', 0.5), t) : 0,
    /** 某一行字在这一页的什么时候出现。报纸式的出字：到点就有，不飘不滑 */
    after: (id: string, at: number, t: number) => t >= frame(when(id, at)) - 1e-4 ? 1 : 0,
  } satisfies Path & Record<string, unknown>;
}
export type AveragePath = ReturnType<typeof createPath>;
