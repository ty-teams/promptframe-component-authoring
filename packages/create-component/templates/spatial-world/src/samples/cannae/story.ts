/**
 * 《坎尼》：公元前 216 年的一场合围，在一张桌子上重摆一遍。
 *
 * 该长什么样，为什么：
 *   - 讲的是位置和次序，所以是一张图、一盒木块、一盏灯。观众看的是「谁挪到了哪里」，不是场面。
 *   - 木块一次只走一步，走完就停。停下来的那一秒，才是观众看懂的时候。
 *   - 镜头锁死，靠硬切换角度：俯视看形势，贴着桌面看人数的压迫。没有一个镜头在飞。
 *   - 只有纸、木头、黑、红四种颜色。字全部印在纸上，和地图一起被灯照着。
 *   - 死亡只用一件事交代：红色的木块被拿走，纸上剩下铅笔描的空格。
 *
 * 史实出处：
 *   兵力与阵形 波利比乌斯《历史》3.113–116；李维《自建城以来》22.46–48
 *   罗马步兵八万、骑兵六千余；迦太基骑兵一万、步兵不超过四万，波利比乌斯 3.113–114
 *   阵亡 波利比乌斯 3.117 约七万；李维 22.49 步兵四万五千五百、骑兵两千七百，合计约四万八千二百
 * 两位史家的数字对不上，所以两个都写出来。战场在河的哪一岸至今有争议，图上只是示意。
 */
import type {AirSettings, Framing, Shot, Story, V3} from '../../stage/types';

/** 一个木块代表一千人 */
export const MEN = 1000;
/** 两军中线在地图上的横坐标。地图宽 20、高 11.25，北在上（-z） */
export const FIELD = 1.2;

export const story: Story = {
  title: '坎尼',
  description: '公元前 216 年，一条弯下去的线怎样围住了比它多一倍的人。',
  beats: [
    {id: 'lamp', seconds: 3.0, label: '开灯，桌上是一张空地图'},
    {id: 'order', seconds: 4.8, label: '摆兵：一排一排落下来'},
    {id: 'facing', seconds: 2.8, label: '贴着桌面，从薄的一边看过去'},
    {id: 'river', seconds: 2.8, label: '河边，骑兵先分胜负'},
    {id: 'press', seconds: 5.2, label: '中央三步后退，弓背被压凹'},
    {id: 'crowd', seconds: 2.2, label: '挤在一起的队列'},
    {id: 'turn', seconds: 4.0, label: '两翼转身向内'},
    {id: 'rear', seconds: 2.2, label: '骑兵从背后回来'},
    {id: 'closed', seconds: 2.8, label: '合上了，停住'},
    {id: 'empty', seconds: 6.2, label: '红色的木块被拿走'},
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
    {beat: 'order', offset: 0.9, seconds: 2.9, text: '罗马，八万步兵。迦太基，四万。'},
    {beat: 'facing', offset: 0.1, seconds: 2.5, text: '汉尼拔让中央向前，弯成一道弓。'},
    {beat: 'river', offset: 0.9, seconds: 1.8, text: '河边，骑兵先分了胜负。'},
    {beat: 'press', offset: 1.0, seconds: 3.6, text: '罗马人往前压。弓背压平了，又凹下去。'},
    {beat: 'turn', offset: 0.3, seconds: 2.3, text: '两翼的步兵，转身向内。'},
    {beat: 'closed', offset: 0.7, seconds: 1.3, text: '四面都合上了。'},
    {beat: 'empty', offset: 1.0, seconds: 4.1, text: '一天之内，约七万人。另一位史家写的是四万八千。'},
  ],
  sound: {
    layers: [{kind: 'hum', from: ['lamp', 0.12], to: ['empty', 0.93], gain: 0.5}],
    hits: [
      {kind: 'click', at: ['lamp', 0.12], gain: 1},
      ...[0.1, 0.17, 0.24, 0.31, 0.38].map(at => ({kind: 'knock' as const, at: ['order', at + 0.02] as const, gain: 1})),
      ...[0.54, 0.62, 0.7].map(at => ({kind: 'knock' as const, at: ['order', at + 0.02] as const, gain: 0.6})),
      {kind: 'drum', at: ['facing', 0], gain: 0.7},
      {kind: 'slide', at: ['river', 0.22], gain: 0.8},
      {kind: 'knock', at: ['river', 0.38], gain: 1.2},
      {kind: 'slide', at: ['press', 0.06], gain: 1}, {kind: 'drum', at: ['press', 0.15], gain: 0.7},
      {kind: 'slide', at: ['press', 0.36], gain: 1}, {kind: 'drum', at: ['press', 0.45], gain: 0.8},
      {kind: 'slide', at: ['press', 0.66], gain: 1}, {kind: 'drum', at: ['press', 0.75], gain: 0.9},
      {kind: 'slide', at: ['crowd', 0.25], gain: 0.7},
      {kind: 'slide', at: ['turn', 0.2], gain: 0.9}, {kind: 'knock', at: ['turn', 0.32], gain: 1},
      {kind: 'slide', at: ['turn', 0.58], gain: 0.9}, {kind: 'knock', at: ['turn', 0.7], gain: 1},
      {kind: 'slide', at: ['rear', 0.25], gain: 1}, {kind: 'drum', at: ['rear', 0.46], gain: 1.2},
      {kind: 'paper', at: ['empty', 0], gain: 0.8},
      {kind: 'click', at: ['empty', 0.94], gain: 0.9},
    ],
    sprinkles: [],
    pads: [],
  },
};

/** 正俯视：画面上方是北 */
const above = (x: number, z: number, height: number, fov = 24): Framing => ({eye: [x, height, z + 0.001], look: [x, 0, z], fov});
const NORTH: V3 = [0, 0, -1];
/** 全图。摆兵、合围、清场用同一个机位，前后才能对照 */
const SHEET = above(0, 0, 25.2);
/** 贴着罗马人的后排看过去。结尾再切回这里，同一个画面，只剩空格 */
const CROWD: Framing = {eye: [-0.95, 0.62, -0.05], look: [0.85, 0.02, 1.35], fov: 28};

export const shots: Shot[] = [
  {beat: 'lamp', at: 0, from: {eye: [-8.6, 3.1, 0.2], look: [-7.0, 0, -3.55], fov: 38}},
  {beat: 'order', at: 0, from: SHEET, up: NORTH},
  // 从迦太基一侧的桌边看过去：近处薄薄一道弓，后面是厚厚的方阵
  {beat: 'facing', at: 0, from: {eye: [-0.75, 0.5, 2.9], look: [1.0, 0.07, 0.62], fov: 26}},
  {beat: 'river', at: 0, from: {eye: [-4.75, 0.52, 0.95], look: [-3.3, 0.07, -0.8], fov: 34}},
  {beat: 'press', at: 0, from: above(1.2, 0.35, 16.2), up: NORTH},
  {beat: 'crowd', at: 0, from: CROWD},
  {beat: 'turn', at: 0, from: above(1.2, 0.75, 13), up: NORTH},
  {beat: 'rear', at: 0, from: {eye: [2.95, 0.42, -0.95], look: [1.55, 0.08, 0.75], fov: 36}},
  {beat: 'closed', at: 0, from: SHEET, up: NORTH},
  {beat: 'empty', at: 0, from: SHEET, up: NORTH},
  {beat: 'empty', at: 0.62, from: CROWD},
];
/** 每个镜头的虚化：0 是全清楚。只有贴着桌面的才虚，像真的微距 */
export const BLUR = [0.006, 0, 0.012, 0.012, 0, 0.013, 0, 0.012, 0, 0, 0.013];

/** 灯在左上方，和地图画坡影的习惯一致。影子长，木块才立得起来 */
export const LAMP = {height: 30, azimuth: -52, color: [2.7, 2.42, 2.0] as V3, room: [0.012, 0.013, 0.015] as V3};
export const air: AirSettings = {haze: 0, veil: 0, disc: 0, stars: 0};

export const PAINT = {
  paper: [0.4, 0.335, 0.235] as V3, ink: [0.018, 0.015, 0.013] as V3, table: [0.06, 0.036, 0.022] as V3,
  wood: [0.3, 0.165, 0.08] as V3, red: [0.27, 0.016, 0.011] as V3, black: [0.022, 0.022, 0.025] as V3,
};
