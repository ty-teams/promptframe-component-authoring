/**
 * 《坎尼》：公元前 216 年的一场合围，在一张桌子上重摆一遍。
 *
 * 该长什么样，为什么：
 *   - 讲的是位置和次序，所以是一张图、一盒木块、一盏灯。观众看的是「谁挪到了哪里」，不是场面。
 *   - 木块一次只走一步，走完就停。停下来的那一秒，才是观众看懂的时候。
 *   - 一个镜头走到底，跟着骑兵绕一圈：贴着桌面看人数的压迫，升起来看谁围住了谁，最后落回圈里。怎么走写在 take.ts。
 *   - 只有纸、木头、黑、红四种颜色，灯照到的一面暖，背光的一面冷。字全部印在纸上，和地图一起被灯照着。
 *   - 死亡只用一件事交代：红色的木块被拿走，纸上剩下铅笔描的空格。
 *
 * 史实出处：
 *   兵力与阵形 波利比乌斯《历史》3.113–116；李维《自建城以来》22.46–48
 *   罗马步兵八万、骑兵六千余；迦太基骑兵一万、步兵不超过四万，波利比乌斯 3.113–114
 *   阵亡 波利比乌斯 3.117 约七万；李维 22.49 步兵四万五千五百、骑兵两千七百，合计约四万八千二百
 * 两位史家的数字对不上，所以两个都写出来。战场在河的哪一岸至今有争议，图上只是示意。
 */
import type {AirSettings, Story, V3} from '../../stage/types';
import {createRoute, type Stop} from './take';

/** 一个木块代表一千人 */
export const MEN = 1000;
/** 两军中线在地图上的横坐标。地图宽 20、高 11.25，北在上（-z） */
export const FIELD = 1.2;

/** 骑兵绕圈时每一步在 press 的几成迈出 */
export const RIDE = [0.03, 0.14, 0.25, 0.35, 0.46, 0.58, 0.74, 0.86];

/** 四面合上，余尾散完、全静的那一刻 */
const SHUT = ['closed', 0.844] as const;

export const story: Story = {
  title: '坎尼',
  description: '公元前 216 年，一条弯下去的线怎样围住了比它多一倍的人。',
  beats: [
    {id: 'lamp', seconds: 3.2, label: '开灯，桌上是一张空地图'},
    {id: 'order', seconds: 5.4, label: '退到高处，一排一排摆兵'},
    {id: 'facing', seconds: 4.2, label: '落到桌面，从薄的一边看过去'},
    {id: 'river', seconds: 3.6, label: '河边，骑兵先分胜负'},
    {id: 'press', seconds: 8.4, label: '跟着骑兵绕到背后；中央三步后退，弓背被压凹'},
    {id: 'turn', seconds: 4.8, label: '镜头升起，两翼转身向内'},
    {id: 'rear', seconds: 2.6, label: '骑兵从背后回来'},
    {id: 'closed', seconds: 3.2, label: '合上了，停住'},
    {id: 'empty', seconds: 10.6, label: '红色的木块被拿走，镜头落回圈里'},
  ],
  words: {
    title: '坎尼', place: 'CANNAE', year: '公元前 216 年',
    romeName: '罗马', romeFoot: '步兵 约 80,000', romeHorse: '骑兵 约 6,000',
    carthageName: '迦太基', carthageFoot: '步兵 约 40,000', carthageHorse: '骑兵 约 10,000',
    scale: '一块木头 = 1,000 人',
    lossName: '罗马一方阵亡', lossA: '约 70,000', sourceA: '波利比乌斯《历史》3.117',
    lossB: '约 48,200', sourceB: '李维《自建城以来》22.49',
    lossNote: '两位史家的记载不一致',
  },
  narration: [
    {beat: 'lamp', offset: 0.9, seconds: 1.9, text: '公元前二一六年，坎尼。'},
    {beat: 'order', offset: 1.4, seconds: 2.9, text: '罗马，八万步兵。迦太基，四万。'},
    {beat: 'facing', offset: 0.6, seconds: 2.5, text: '汉尼拔让中央向前，弯成一道弓。'},
    {beat: 'river', offset: 1.2, seconds: 1.8, text: '河边，骑兵先分了胜负。'},
    {beat: 'press', offset: 0.7, seconds: 3.6, text: '罗马人往前压。弓背压平了，又凹下去。'},
    {beat: 'press', offset: 5.1, seconds: 2.6, text: '骑兵没有停，绕到了他们背后。'},
    {beat: 'turn', offset: 0.8, seconds: 2.3, text: '两翼的步兵，转身向内。'},
    {beat: 'closed', offset: 0.7, seconds: 1.3, text: '四面都合上了。'},
    {beat: 'empty', offset: 1.0, seconds: 4.1, text: '一天之内，约七万人。另一位史家写的是四万八千。'},
  ],
  // 全是真录音打底：一条不断的马蹄声从冲锋铺到合围，远近左右照镜头离骑兵多远写；步兵是脚步加铠甲，走一步涌一下
  sound: {
    layers: [
      {kind: 'hum', from: ['lamp', 0.12], to: ['order', 0.15], gain: 0.5},
      {kind: 'breeze', from: ['order', 0], to: ['closed', 0.82], gain: 0.1},
      {kind: 'gallop', from: ['river', 0.28], to: SHUT, gain: 1, fade: 0.7, along: [
        {at: ['river', 0.36], far: 0.05, pan: 0.1},
        {at: ['press', 0], far: 0.3, pan: 0},                                    // 他们跑在前头，镜头追
        {at: ['press', 0.25], far: 0.12, pan: 0},
        {at: ['press', 0.5], far: 0.5, pan: -0.35}, {at: ['press', 0.8], far: 0.62, pan: -0.7},   // 绕到罗马人背后，隔着人，又远又闷
        {at: ['turn', 0.35], far: 0.95, pan: -0.3}, {at: ['turn', 0.85], far: 0.75, pan: 0.4},
        {at: ['rear', 0.12], far: 0.5, pan: 0.2}, {at: ['rear', 0.34], far: 0, pan: 0, gain: 1.3},  // 从背后压上来
        {at: ['closed', 0.1], far: 0.1, gain: 1.1}, {at: ['closed', 0.6], far: 0, gain: 1.4}, {at: ['closed', 0.84], far: 0.7, gain: 1.2},   // 蹄声往远处散开，七成秒才没
      ]},
      {kind: 'march', from: ['order', 0.05], to: SHUT, gain: 1, fade: 0.6, along: [
        {at: ['order', 0.22], gain: 0.5}, {at: ['order', 0.8], gain: 0.5}, {at: ['facing', 0], gain: 0.2}, {at: ['river', 0.3], gain: 0.16},
        {at: ['press', 0], gain: 0.2}, {at: ['press', 0.15], gain: 0.5}, {at: ['press', 0.9], gain: 0.7},
        {at: ['turn', 0.2], gain: 0.45}, {at: ['rear', 0.3], gain: 0.4}, {at: ['closed', 0.1], gain: 0.5}, {at: ['closed', 0.62], gain: 1.2},
      ]},
      // 两翼的步兵，一左一右合过来
      ...[-0.8, 0.8].map(pan => ({kind: 'march' as const, from: ['turn', 0.2] as const, to: SHUT, gain: [0.25, 0.7] as [number, number], fade: 0.6, along: [{at: ['turn', 0.2] as const, pan}, {at: ['closed', 0.8] as const, pan: pan / 2}]})),
      {kind: 'armour', from: ['order', 0.05], to: SHUT, gain: 1, fade: 0.15, along: [
        {at: ['order', 0.25], gain: 0.45}, {at: ['facing', 0.2], gain: 0.35}, {at: ['river', 0.4], gain: 0.15},
        {at: ['press', 0.15], gain: 0.4}, {at: ['turn', 0.2], gain: 0.4}, {at: ['closed', 0], gain: 0.7}, {at: ['closed', 0.62], gain: 1.4}, {at: ['closed', 0.72], far: 0.45, gain: 0.7},
      ]},
      // 合上以后蹄声散开，铠甲还轻轻响一两下，再全静半秒，红木块才被拿走。镜头落到空格前再静半秒
      {kind: 'hum', from: ['empty', 0], to: ['empty', 0.765], gain: 0.5}, {kind: 'hum', from: ['empty', 0.81], to: ['empty', 0.95], gain: 0.3},
    ],
    hits: [
      {kind: 'click', at: ['lamp', 0.12], gain: 1},
      ...[0.2, 0.27, 0.34, 0.41, 0.48].map(at => ({kind: 'tramp' as const, at: ['order', at + 0.02] as const, gain: 0.7})),
      ...[0.6, 0.68, 0.76].map(at => ({kind: 'tramp' as const, at: ['order', at + 0.02] as const, gain: 0.5})),
      {kind: 'snort', at: ['facing', 0.4], gain: 0.4}, {kind: 'snort', at: ['river', 0.07], gain: 0.5},
      {kind: 'neigh', at: ['river', 0.49], gain: 0.45},
      ...[0.1, 0.38, 0.68, 0.9].map(at => ({kind: 'tramp' as const, at: ['press', at + 0.02] as const, gain: 1.1})),
      ...[0.3, 0.64].map(at => ({kind: 'tramp' as const, at: ['turn', at + 0.02] as const, gain: 1})),
      {kind: 'paper', at: ['empty', 0], gain: 1.3},
      {kind: 'click', at: ['empty', 0.95], gain: 0.9},
    ],
    sprinkles: [],
    pads: [],
  },
};

/** 骑兵走的那条线：沿河往北，绕过罗马人背后，到东边。镜头跟着它，铅笔也画它 */
export const ROUTE = createRoute([[-3.45, 2.1], [-3.45, -1.2], [-2.8, -2.35], [-0.7, -2.75], [2.4, -2.75], [4.6, -2.45], [5.5, -1.6]]);

export const TAKE: Stop[] = [
  {beat: 'lamp', at: 0, eye: [-8.6, 3.1, 0.2], look: [-7.0, 0, -3.55], fov: 38, hold: 1.6, blur: 0.006},
  // 高处：两边的兵一排排落下来，先看清谁多谁少
  {beat: 'order', at: 0.24, eye: [-1.9, 10.9, 9.6], look: [-1.75, 0, 0.3], fov: 39, hold: 3.4},
  // 落到迦太基一侧的桌边：近处薄薄一道弓，后面是厚厚的方阵
  {beat: 'facing', at: 0.46, eye: [-0.7, 1.1, 3.7], look: [0.95, 0, 0.75], fov: 31, hold: 1.5, blur: 0.012},
  // 挪到自己的骑兵背后，等他们冲出去
  {beat: 'river', at: 0.28, eye: [-4.75, 1.35, 3.5], look: [-3.35, 0, 0], fov: 34, hold: 1.9, blur: 0.012},
  {beat: 'press', at: 0.24, eye: [-5.1, 1.7, -0.2], look: [-2.6, 0, -2.5], fov: 36, blur: 0.007},
  {beat: 'press', at: 0.5, eye: [-2.9, 1.95, -4.9], look: [0.1, 0, -2.1], fov: 38, blur: 0.005},
  // 罗马人的背后：前面在往里陷，后面没人看
  {beat: 'press', at: 0.8, eye: [2.6, 2.8, -5.0], look: [1.7, 0, -0.15], fov: 38, hold: 1.7, blur: 0.009},
  {beat: 'turn', at: 0.55, eye: [7.6, 6.6, -1.6], look: [1.6, 0, 0.6], fov: 36},
  // 升到高处，四面合上，停住
  {beat: 'rear', at: 0.35, eye: [3.6, 9.6, 7.4], look: [1.2, 0, 0.75], fov: 32, hold: 4.6},
  {beat: 'empty', at: 0.15, eye: [-2.2, 11.0, 9.2], look: [-2.3, 0, 0.5], fov: 37, hold: 3.4},
  // 落回圈里
  {beat: 'empty', at: 0.81, eye: [0.1, 0.62, 2.0], look: [1.5, 0, 0.7], fov: 34, hold: 1.9, blur: 0.013},
];

/** 灯在左上方，和地图画坡影的习惯一致。影子长，木块才立得起来。灯暖，屋里漫进来的光冷，影子里才有颜色 */
export const LAMP = {height: 30, azimuth: -52, color: [2.95, 2.36, 1.68] as V3, room: [0.022, 0.03, 0.046] as V3};
export const air: AirSettings = {haze: 0, veil: 0, disc: 0, stars: 0};

export const PAINT = {
  paper: [0.4, 0.335, 0.235] as V3, ink: [0.018, 0.015, 0.013] as V3, table: [0.06, 0.036, 0.022] as V3,
  wood: [0.3, 0.165, 0.08] as V3, red: [0.27, 0.016, 0.011] as V3, black: [0.022, 0.022, 0.025] as V3,
};
