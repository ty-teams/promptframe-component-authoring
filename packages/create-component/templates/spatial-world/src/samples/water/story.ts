/**
 * 《一滴水的旅程》：时间、镜头、文字、光线、旁白和声音都在这里。
 *
 * 改稿只看这个文件：
 *   - 某一段想停久一点：改 beats 里那一段的 seconds，后面的一切自己顺延
 *   - 镜头远一点、低一点：改 camera 里对应那一行
 *   - 颜色和天光：改 light、PALETTE、grade
 *
 * 该长什么样，为什么：水的一生本来就没有断点，所以镜头跟着一滴水一直走，不切；
 * 光是同一个清晨慢慢亮起来；字只出现一次，等镜头停在海面上再读。
 */
import type {AirSettings, CameraKey, Grade, LightKey, Story, V3} from '../../stage/types';

/** 世界里的几个地点。一个单位约 100 米，镜头大致一直朝 -z 看，观众不会迷路。 */
export const PLACES = {
  cloud: [0, 44, 0] as V3, //           开场那片云，水滴在这里成形
  lake: [0, 0, 0] as V3, //             正下方就是湖
  sea: [1.2, 0, -51] as V3, //          水流到这里停下来，字立在它前方
  words: [-0.45, 0.1, -58.5] as V3, //  字的底边，偏左，把右边让给太阳
  homeCloud: [1.2, 44, -62] as V3, //   收尾的云，和开场共用一份云形，所以构图能对上
};

/** 贴水飞行：镜头骑在河道上，在水滴后面 behind，离水面 height，看向前方 ahead。 */
export const RIDE = {behind: 1.75, height: 0.6, ahead: 3.4, lookHeight: 0.5, fov: 54, /** 过弯侧倾，太大会晕 */ bank: 0.05};

export const PALETTE = {
  /** 涟漪和等高线 */
  line: [1.55, 0.92, 0.42] as V3,
  /** 山还没长出材质时的底色 */
  ink: [0.012, 0.026, 0.045] as V3,
  words: [1.9, 1.62, 1.25] as V3,
  vapor: [2.1, 1.25, 0.6] as V3,
  waterDeep: [0.004, 0.022, 0.032] as V3,
  waterShallow: [0.02, 0.085, 0.085] as V3,
};

export const story: Story = {
  title: '一滴水的旅程',
  description: '一滴水从云里出发，落进山谷的湖，顺河入海，再回到云里。',
  beats: [
    {id: 'birth', seconds: 3.8, label: '云里，一颗水滴成形'},
    {id: 'fall', seconds: 4.2, label: '坠落，看见山河'},
    {id: 'ripple', seconds: 1.5, label: '落进湖里，涟漪扩开'},
    {id: 'contour', seconds: 4.5, label: '涟漪变成等高线，山从线里长出来'},
    {id: 'river', seconds: 6.6, label: '贴着水面顺流而下，到海'},
    {id: 'sea', seconds: 4.4, label: '停下来，读海面上的字'},
    {id: 'rise', seconds: 4.0, label: '水汽蒸腾，镜头跟着升'},
    {id: 'home', seconds: 3.0, label: '回到开场那片云'},
  ],
  words: {small: '水汽在空中', large: '平均只停留约 9 天'},

  narration: [
    {beat: 'birth', offset: 0.7, seconds: 3.2, text: '每一朵云里，都有一滴水正要出发。'},
    {beat: 'fall', offset: 1.5, seconds: 2.5, text: '它离开云，落进山里的湖。'},
    {beat: 'contour', offset: 0.5, seconds: 3.3, text: '涟漪走到哪里，山谷就在哪里醒来。'},
    {beat: 'river', offset: 0.7, seconds: 3.5, text: '它顺着河谷往下走，绕过山，去见海。'},
    {beat: 'sea', offset: -0.1, seconds: 3.1, text: '水汽在空中，平均只停留约九天。'},
    {beat: 'rise', offset: -0.2, seconds: 2.4, text: '太阳一晒，它又轻轻起身，'},
    {beat: 'home', offset: -0.7, seconds: 2.6, text: '回到天上，等着下一次出发。'},
  ],

  sound: {
    layers: [
      {kind: 'wind', from: ['birth', 0], to: ['home', 1], gain: 0.35, follow: 1},
      {kind: 'rain', from: ['fall', 0.4], to: ['fall', 1], gain: 0.4},
      {kind: 'rumble', from: ['contour', 0.12], to: ['contour', 0.95], gain: 0.8},
      {kind: 'stream', from: ['contour', 0.8], to: ['sea', 0.1], gain: 0.8},
      {kind: 'waves', from: ['river', 0.72], to: ['rise', 0.8], gain: 0.9},
      {kind: 'air', from: ['rise', 0.2], to: ['home', 1], gain: 0.4},
    ],
    hits: [
      {kind: 'drop', at: ['birth', 0.72], gain: 0.3},
      {kind: 'splash', at: ['ripple', 0], gain: 1},
      {kind: 'drop', at: ['ripple', 0.63], gain: 0.55},
      {kind: 'chime', at: ['contour', 0.1], gain: 0.3},
      {kind: 'drop', at: ['home', 0.72], gain: 0.4},
    ],
    sprinkles: [
      {kind: 'bubbles', from: ['river', 0], to: ['sea', 0.05], perSecond: 14, gain: 0.3},
      {kind: 'sparkle', from: ['sea', 0.9], to: ['home', 0.85], perSecond: 8, gain: 0.5},
    ],
    pads: [
      {from: ['birth', 0], to: ['fall', 0.7], notes: [146.8, 370], gain: 0.7},
      {from: ['contour', 0.1], to: ['river', 0.6], notes: [146.8, 220], gain: 0.8},
      {from: ['river', 0.8], to: ['rise', 0.9], notes: [146.8, 220, 329.6], gain: 0.6},
      {from: ['rise', 0.2], to: ['home', 1], notes: [146.8, 220, 370], gain: 1},
    ],
  },
};

export const camera: CameraKey[] = [
  // 云里：贴得很近，慢慢再近一点
  {beat: 'birth', at: 0, eye: [-0.16, -0.05, 1.0], look: [0.2, 0.05, 0], fov: 36},
  {beat: 'birth', at: 0.85, eye: [-0.1, -0.03, 0.74], look: [0.13, 0.03, 0], fov: 36},
  // 坠落：先被甩开一点，再从水滴后上方俯看，山河在它下面展开
  {beat: 'fall', at: 0.16, eye: [-0.05, 0.12, 0.8], look: [0.1, 0.0, 0], fov: 38},
  {beat: 'fall', at: 0.46, eye: [0.03, 0.56, 1.0], look: [0.02, -0.04, -0.4], fov: 52},
  {beat: 'fall', at: 0.86, eye: [0.05, 0.92, 0.86], look: [0, -0.06, -0.12], fov: 52},
  // 落水：低头看涟漪。这时画面里只有水，山在这一刻换成「还没长出来」
  {beat: 'ripple', at: 0.0, eye: [0.05, 0.95, 1.05], look: [0, -0.1, -0.12], fov: 48},
  {beat: 'ripple', at: 0.6, eye: [0.02, 0.92, 1.75], look: [0, 0.0, -0.45], fov: 44},
  // 升起来，看涟漪长成等高线
  {beat: 'contour', at: 0.36, eye: [-1.5, 13.5, 12.5], look: [0, 0, -7.0], fov: 44},
  {beat: 'contour', at: 0.66, eye: [-1.0, 14.5, 14.5], look: [0, 0.8, -11], fov: 44},
  // 俯冲回水面，接贴水飞行。这一段镜头骑在河道上，见 RIDE
  {beat: 'river', at: 0.02, eye: [0, 1.3, 3.4], look: [0, 0.3, -5], fov: 48},
  // 到海：放慢，停住
  {beat: 'sea', at: 0.12, eye: [0, 0.66, 3.0], look: [0.4, 0.78, -7.5], fov: 40},
  {beat: 'sea', at: 0.98, eye: [0.12, 0.64, 2.5], look: [0.4, 0.82, -7.5], fov: 39},
  // 蒸腾：跟着光点上去，海面留在画面下方，才看得出在升高
  {beat: 'rise', at: 0.4, eye: [0, 1.0, 3.2], look: [0.2, -0.3, -3.5], fov: 50},
  {beat: 'rise', at: 0.8, eye: [-0.3, 0.3, 1.8], look: [0.2, 0.05, -0.6], fov: 44},
  // 回云：最后两行抄开场的构图
  {beat: 'home', at: 0.35, eye: [-0.16, -0.05, 1.0], look: [0.2, 0.05, 0], fov: 36},
  {beat: 'home', at: 1, eye: [-0.1, -0.03, 0.74], look: [0.13, 0.03, 0], fov: 36},
];

// 整片是同一个早晨，太阳一直在升
export const light: LightKey[] = [
  {beat: 'birth', at: 0, sun: 2.6, sunColor: [2.7, 1.35, 0.72], zenith: [0.022, 0.058, 0.13], horizon: [0.25, 0.2, 0.22], glow: [0.95, 0.4, 0.15], fog: 0.03},
  {beat: 'fall', at: 0.5, sun: 4.0, sunColor: [3.1, 1.7, 0.95], zenith: [0.028, 0.075, 0.155], horizon: [0.27, 0.235, 0.25], glow: [1.0, 0.46, 0.19], fog: 0.03},
  {beat: 'ripple', at: 0.1, sun: 4.6, sunColor: [3.2, 1.8, 1.0], zenith: [0.04, 0.105, 0.2], horizon: [0.3, 0.27, 0.29], glow: [1.05, 0.5, 0.21], fog: 0.028},
  {beat: 'contour', at: 0.2, sun: 5.0, sunColor: [3.2, 1.8, 1.0], zenith: [0.026, 0.07, 0.14], horizon: [0.2, 0.2, 0.23], glow: [0.85, 0.42, 0.19], fog: 0.025},
  {beat: 'river', at: 0.3, sun: 7.0, sunColor: [4.4, 2.55, 1.35], zenith: [0.036, 0.095, 0.185], horizon: [0.33, 0.28, 0.27], glow: [1.2, 0.58, 0.24], fog: 0.045},
  {beat: 'sea', at: 0.2, sun: 3.2, sunColor: [3.0, 1.45, 0.7], zenith: [0.024, 0.068, 0.145], horizon: [0.25, 0.185, 0.18], glow: [0.95, 0.4, 0.15], fog: 0.02},
  {beat: 'rise', at: 0.4, sun: 6.0, sunColor: [3.3, 1.8, 0.92], zenith: [0.03, 0.08, 0.165], horizon: [0.3, 0.235, 0.225], glow: [1.1, 0.5, 0.19], fog: 0.02},
  {beat: 'home', at: 1, sun: 4.6, sunColor: [3.3, 1.75, 0.92], zenith: [0.028, 0.07, 0.15], horizon: [0.32, 0.245, 0.245], glow: [1.15, 0.5, 0.19], fog: 0.03},
];
/** 主光从正前方往右偏多少度 */
export const SUN_AZIMUTH = 13;
export const air: AirSettings = {haze: 0.0042, veil: 1, disc: 1, stars: 0};
export const grade: Grade = {exposure: 1.12, bloom: 0.16, vignette: 0.26, grain: 0.012, saturation: 1.06, shutter: 0.3, contact: 0, rays: 0.42};
