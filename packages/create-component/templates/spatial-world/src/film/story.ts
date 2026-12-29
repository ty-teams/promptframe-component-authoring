/**
 * 你的片子从这里开始写。现在放的是 10 秒的底子：两个地方、一条走过去的路，光线、材质、空气都已经搭好，
 * 换掉主角、地方和颜色就是你的片子。球和石板只是占位，这套构图也不必留。
 *
 * 动手前把这几句换成你自己的：主角是什么，观众该看见什么，镜头为什么这样走，光从哪来，哪里停下来读。
 */
import {createRoad, type Door} from '../stage/road';
import {hourLight, sunAt, type Timeline} from '../stage/timeline';
import type {AirSettings, Light, Story, V3} from '../stage/types';
import {voice} from './voice';

export const story: Story = {
  title: '起点',
  description: '光线、材质、空气和镜头的底子，请换成你的片子。',
  beats: [
    {id: 'hall', seconds: 3, label: '屋里，看清主角'},
    {id: 'through', seconds: 3.4, label: '从窗口走出去，外面是同一颗球，大了许多倍'},
    {id: 'field', seconds: 3.6, label: '落定，读字'},
  ],
  words: {note: '从这里开始'},
  narration: [], voice,
  sound: {layers: [], hits: [], sprinkles: [], pads: []},
};

/** 主角在两个地方里各在哪、多大：屋里石墩上一颗，外面地平线上一颗 */
export const HERO: Record<'hall' | 'field', [at: V3, radius: number]> = {hall: [[-0.55, 1.22, 0], 0.5], field: [[-13, 11, -70], 11]};

/** 窗：屋里墙上 2 米高的洞，外面是离地 7 米、12 米高的一块。大了六倍，走出去就小了六倍 */
export const WINDOW: Door = {of: 'hall', at: [0.9, 1.7, -3.2], face: [0, 0, 1], wide: 2.6, high: 2, clear: 0, to: {at: [0, 7, 20], face: [0, 0, 1], high: 12}};

/** 一条路：每个地方写几站，中间隔一扇门。hold 是落定几秒，不写就是路过。写法和报错都在 road.ts */
export const createRoute = (timeline: Timeline) => createRoad(timeline, [
  {in: 'hall', stops: [
    {beat: 'hall', at: 0, eye: [-2.3, 1.5, 4.6], look: [-0.3, 1.25, 0], fov: 34, hold: 1.8},
    {beat: 'through', at: 0.3, eye: [0.75, 1.68, -0.9], look: [0.9, 1.7, -3.2], fov: 40},
  ]},
  {by: WINDOW},
  {in: 'field', stops: [{beat: 'field', at: 0, eye: [6, 5, -28], look: [-6, 10, -70], fov: 40, hold: 3.6}]},
]);

/** 每个地方一套光。屋里主光偏暖、环境光压得暗，受光和背光两面才分得开；外面是傍晚 */
export const LIGHTS: Record<string, Light> = {
  hall: {sun: sunAt(24, -72), sunColor: [5.2, 4.1, 3.1], zenith: [0.026, 0.031, 0.037], horizon: [0.23, 0.225, 0.225], glow: [0.55, 0.42, 0.3], fog: 0.02},
  field: {...hourLight(17.2, -60), air: {haze: 0.0022, veil: 0.7}},
};
/** haze 让远处慢慢化进空气，远近就分出来了。地方越大要越小，外面那份写在上面 */
export const air: AirSettings = {haze: 0.03, veil: 0, disc: 0, stars: 0};
