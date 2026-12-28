/**
 * 你的片子从这里开始写。现在放的是 6 秒的底子：光线、材质、空气和镜头都已经搭好，
 * 换掉主角和颜色就是你的片子。球和石板只是占位，这套构图也不必留。
 *
 * 动手前把这几句换成你自己的：主角是什么，观众该看见什么，镜头为什么这样走，光从哪来，哪里停下来读。
 */
import type {AirSettings, CameraKey, LightKey, Story, V3} from '../stage/types';
import {voice} from './voice';

export const story: Story = {
  title: '起点',
  description: '光线、材质、空气和镜头的底子，请换成你的片子。',
  beats: [
    {id: 'approach', seconds: 3.6, label: '从近处的遮挡后面走出来，看见主角'},
    {id: 'settle', seconds: 2.4, label: '停住，光照到主角身上'},
  ],
  words: {note: '从这里开始'},
  narration: [], voice,
  sound: {layers: [], hits: [], sprinkles: [], pads: []},
};

/** 主角在哪。镜头、对齐都看它 */
export const HERO: V3 = [0, 1.22, 0];

/** 机位相对主角写。头两行一样就是起步前停一下，最后两行一样就是停稳。要硬切，改用 timeline.ts 的 createShots */
export const camera: CameraKey[] = [
  {beat: 'approach', at: 0, eye: [-3.9, -0.55, 6.4], look: [-0.9, 0.35, 0], fov: 34},
  {beat: 'approach', at: 0.1, eye: [-3.9, -0.55, 6.4], look: [-0.9, 0.35, 0], fov: 34},
  {beat: 'settle', at: 0.25, eye: [-0.6, -0.2, 4.6], look: [-0.75, 0.22, 0], fov: 34},
  {beat: 'settle', at: 1, eye: [-0.6, -0.2, 4.6], look: [-0.75, 0.22, 0], fov: 34},
];

/** 主光偏暖、环境光偏冷又压得暗，受光和背光两面才分得开。镜头停稳时主光也升到最亮 */
export const light: LightKey[] = [
  {beat: 'approach', at: 0, sun: 13, sunColor: [2.2, 1.65, 1.2], zenith: [0.018, 0.021, 0.025], horizon: [0.13, 0.13, 0.135], glow: [0.3, 0.22, 0.15], fog: 0.02},
  {beat: 'settle', at: 0.3, sun: 22, sunColor: [5.2, 4.1, 3.1], zenith: [0.026, 0.031, 0.037], horizon: [0.23, 0.225, 0.225], glow: [0.55, 0.42, 0.3], fog: 0.02},
];
/** 主光从正前方往右偏多少度，负数是往左 */
export const SUN_AZIMUTH = -72;

/** haze 让远处慢慢化进空气，远近就分出来了。尺度变大时要跟着改小 */
export const air: AirSettings = {haze: 0.03, veil: 0, disc: 0, stars: 0};
