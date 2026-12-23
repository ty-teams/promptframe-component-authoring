/**
 * 《还亮着的灯》：一点光从窗里出来，飞过大街，看着楼群站成一张图表，再回到窗前。
 *
 * 全由实体构成的世界，适合拿来改数据、机械、微观结构这类题材。改稿只看这个文件，画法在 index.ts。
 */
import type {Story, V3} from '../../stage/types';

/** 一个单位约 10 米。大街沿 -z 方向，左右两边是楼。 */
export const PLACES = {
  window: [-1.78, 6.05, 0.2] as V3, //     开场那扇窗
  plaza: [0, 0, -98] as V3, //             楼群在这里站成图表
  words: [11.5, 5.6, -100] as V3, //       字的底边，立在矮的那一侧上空
  homeWindow: [-1.78, 6.05, -159.8] as V3, // 收尾那扇窗。和开场隔着 160，楼一样，所以构图能对上
};

/** 图表：从中午 12 点到第二天 11 点，每个钟头还亮着几成灯。示例数据，换成真实数据时一起改 words 和来源。 */
export const HOURS = [22, 22, 24, 27, 35, 52, 74, 92, 100, 96, 80, 58, 36, 21, 13, 10, 11, 16, 28, 40, 38, 30, 25, 23];
/** 光停在哪一根上：凌晨 3 点 */
export const FOCUS = 15;

export const PALETTE = {
  concrete: [0.075, 0.08, 0.095] as V3,
  asphalt: [0.022, 0.024, 0.03] as V3,
  /** 窗里的灯，暖的和冷的 */
  warm: [2.6, 1.45, 0.62] as V3,
  cool: [1.1, 1.5, 1.9] as V3,
  /** 主角那点光，也是图表里被点亮的那根 */
  hero: [9.0, 5.2, 2.0] as V3,
  words: [1.9, 1.7, 1.4] as V3,
};

export const story: Story = {
  title: '还亮着的灯',
  description: '一点光从一扇窗里出来，飞过夜里的大街，看见整座城市站成一张图表，再回到窗前。',
  beats: [
    {id: 'window', seconds: 3.2, label: '一扇亮着的窗，光从里面出来'},
    {id: 'avenue', seconds: 5.4, label: '贴着大街往前飞，两边是楼'},
    {id: 'gather', seconds: 4.4, label: '升起来，楼群走到一起站成图表'},
    {id: 'read', seconds: 4.4, label: '停下来，读最矮的那一根'},
    {id: 'dawn', seconds: 4.0, label: '灯一排排熄灭，天亮起来，继续往前'},
    {id: 'home', seconds: 2.6, label: '回到窗前'},
  ],
  words: {small: '凌晨 3 点 · 示例数据', large: '10 盏灯还亮着 1 盏'},

  camera: [
    {beat: 'window', at: 0, eye: [2.3, -0.5, 2.5], look: [0, 0.25, -0.5], fov: 38},
    {beat: 'window', at: 0.75, eye: [1.7, -0.35, 1.9], look: [0.05, 0.15, -0.5], fov: 38},
    // 大街：落在光的后面，压低，两边的楼从身旁掠过
    {beat: 'avenue', at: 0.22, eye: [0.35, 0.5, 4.2], look: [0, 0.3, -5], fov: 56},
    {beat: 'avenue', at: 0.8, eye: [-0.3, 0.45, 3.6], look: [0, 0.7, -6], fov: 60},
    // 升起来看全景，再往下落到图表前面
    {beat: 'gather', at: 0.45, eye: [-3, 9, 15], look: [0, -4, -16], fov: 50},
    {beat: 'read', at: 0.02, eye: [-6.0, 4.2, 27], look: [-5.2, 3.6, 0], fov: 41},
    {beat: 'read', at: 0.96, eye: [-6.4, 3.8, 25.4], look: [-5.2, 3.5, 0], fov: 41},
    // 天亮：从图表上方越过去，往前落回街边
    {beat: 'dawn', at: 0.45, eye: [-1, 4.5, 11], look: [0, -1, -14], fov: 54},
    {beat: 'dawn', at: 0.9, eye: [1.9, 0.6, 5], look: [0, 0.2, -2], fov: 46},
    {beat: 'home', at: 0.55, eye: [2.3, -0.5, 2.5], look: [0, 0.25, -0.5], fov: 38},
    {beat: 'home', at: 1, eye: [1.9, -0.4, 2.1], look: [0.03, 0.18, -0.5], fov: 38},
  ],

  // 从深夜到天刚亮。主光先是月光，后来是太阳
  light: [
    {beat: 'window', at: 0, sun: 34, sunColor: [0.16, 0.22, 0.38], zenith: [0.006, 0.012, 0.03], horizon: [0.05, 0.05, 0.085], glow: [0.1, 0.07, 0.07], fog: 0.02},
    {beat: 'gather', at: 0.5, sun: 34, sunColor: [0.2, 0.28, 0.46], zenith: [0.007, 0.014, 0.036], horizon: [0.05, 0.055, 0.095], glow: [0.1, 0.07, 0.07], fog: 0.012},
    {beat: 'read', at: 0.9, sun: 30, sunColor: [0.24, 0.3, 0.46], zenith: [0.01, 0.02, 0.05], horizon: [0.11, 0.09, 0.135], glow: [0.2, 0.11, 0.08], fog: 0.016},
    {beat: 'dawn', at: 0.7, sun: 8, sunColor: [2.0, 0.98, 0.5], zenith: [0.028, 0.06, 0.13], horizon: [0.3, 0.2, 0.2], glow: [0.95, 0.42, 0.17], fog: 0.03},
    {beat: 'home', at: 1, sun: 9, sunColor: [2.2, 1.15, 0.6], zenith: [0.03, 0.065, 0.14], horizon: [0.32, 0.22, 0.21], glow: [0.95, 0.44, 0.18], fog: 0.03},
  ],
  sunAzimuth: 24,
  air: {haze: 0.0075, veil: 0.6, disc: 0.7, stars: 0.5},
  grade: {exposure: 1.25, bloom: 0.2, vignette: 0.3, grain: 0.012, saturation: 1.05, shutter: 0.4, contact: 0.8, rays: 0.25},

  narration: [
    {beat: 'window', offset: 0.6, seconds: 2.6, text: '夜深了，这扇窗还亮着。'},
    {beat: 'avenue', offset: 1.2, seconds: 3.4, text: '把全城的灯按钟点排成一排，会看到什么？'},
    {beat: 'read', offset: -0.1, seconds: 3.3, text: '凌晨三点，每十盏灯，只剩一盏。'},
    {beat: 'dawn', offset: 0.9, seconds: 2.8, text: '天亮之前，总有人还醒着。'},
  ],

  sound: {
    layers: [
      {kind: 'wind', from: ['window', 0.6], to: ['home', 1], gain: 0.3, follow: 1},
      {kind: 'hum', from: ['window', 0], to: ['dawn', 0.7], gain: 0.4},
      {kind: 'rumble', from: ['gather', 0.15], to: ['gather', 0.95], gain: 0.7},
      {kind: 'air', from: ['dawn', 0.3], to: ['home', 1], gain: 0.5},
    ],
    hits: [
      {kind: 'click', at: ['window', 0.3], gain: 0.5},
      {kind: 'whoosh', at: ['avenue', 0.12], gain: 0.5},
      {kind: 'thud', at: ['gather', 0.93], gain: 0.6},
      {kind: 'chime', at: ['read', 0.06], gain: 0.5},
      {kind: 'click', at: ['home', 0.7], gain: 0.4},
    ],
    sprinkles: [{kind: 'ticks', from: ['dawn', 0], to: ['dawn', 0.7], perSecond: 11, gain: 0.4}],
    pads: [
      {from: ['window', 0], to: ['gather', 0.4], notes: [110, 164.8], gain: 0.8},
      {from: ['gather', 0.1], to: ['dawn', 0.3], notes: [110, 220, 277.2], gain: 0.8},
      {from: ['dawn', 0.1], to: ['home', 1], notes: [146.8, 220, 370], gain: 1},
    ],
  },
};
