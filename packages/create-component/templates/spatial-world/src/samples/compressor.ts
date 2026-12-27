/**
 * 压气机：老工厂里一台皮带带动的压气机，连杆推一下，压力表往上跳一格。镜头从全貌一口气推到铆钉跟前。
 * 看两件事：整台机器怎么用 stage/workshop.ts 拼（先立外形 shape，再补细节 detail），会动的几件怎么按时间摆。
 * 把 detail 那一行去掉再看，就知道近处像不像真的靠的是什么。
 */
import {cinema, studio} from '../stage/cinema';
import {createFloor} from '../stage/floor';
import {ease, hex, mix, type V3} from '../stage/maths';
import {createSolids} from '../stage/solids';
import {brick} from '../stage/surfaces';
import {createText} from '../stage/text';
import {createRig, follow} from '../stage/timeline';
import type {CameraKey, Light, Path, World} from '../stage/types';
import {circle, createWorkshop, skins, type Workshop} from '../stage/workshop';

/** 曲轴在哪；曲柄多长、连杆多长；飞轮多大；压力表在哪 */
const CRANK: V3 = [-0.72, 1.78, 0.215];
const [THROW, ROD, WHEEL] = [0.15, 0.62, 0.72];
const GAUGE: V3 = [0.42, 1.08, 0.52];
/** 储气罐：中心高、半径、从哪开始 */
const TANK = {y: 0.8, r: 0.42, x: -1.15};
const TURN = Math.PI * 2;

/** 每 0.8 秒一转 */
const angleAt = (t: number) => -(t / 0.8) * TURN + 0.6;
/** 滑块走到哪：曲柄和连杆定死的，不能随便写 */
const slideAt = (a: number) => CRANK[0] + THROW * Math.cos(a) + Math.sqrt(ROD * ROD - (THROW * Math.sin(a)) ** 2);
/** 表上的压力，0 到 10：活塞每推一下涨一截，指针过头一点再弹回来 */
const pressureAt = (t: number) => {
  const strokes = t / 0.8 + 0.4;
  const k = Math.floor(strokes);
  const since = (strokes - k) * 0.8;
  return 1.1 + 0.3 * (k + ease(0, 0.16, since) + 0.5 * Math.exp(-since * 9) * Math.sin(since * 42));
};

const night: Light = {sun: [-0.35, 0.6, -0.7], sunColor: [0.1, 0.14, 0.22], zenith: [0.012, 0.014, 0.02], horizon: [0.035, 0.036, 0.042], glow: [0, 0, 0], fog: 0};
const air = {haze: 0.006, veil: 0, disc: 0, stars: 0};
const camera: CameraKey[] = [
  {beat: 'whole', at: 0, eye: [-1.6, 1.7, 5.1], look: [-0.1, 1.27, 0], fov: 32},
  {beat: 'whole', at: 0.75, eye: [-0.9, 1.75, 4.6], look: [-0.1, 1.3, 0], fov: 32},
  {beat: 'work', at: 0.35, eye: [0.05, 1.8, 2.05], look: [-0.12, 1.6, 0.2], fov: 32},
  {beat: 'rivet', at: 0.1, eye: [0.72, 1.2, 1.3], look: [0.3, 1.04, 0.42], fov: 31},
  {beat: 'rivet', at: 1, eye: [0.2, 1.0, 0.87], look: [0.245, 0.995, 0.4], fov: 30},
];

const PAINT = skins.paint(hex('#4b6156'));
const DARK = skins.iron();

/** 第一步，外形：先不管近处，只求远看是这台机器。还回后面要在上面补细节的那几块 */
function shape(shop: Workshop) {
  for (const x of [-0.74, 0.74]) {
    shop.box([0.24, 0.14, 1.2], skins.wood(), {at: [x, 0.07, 0]});
    // 托罐子的鞍座，上边是一道贴着罐身的弧
    const arc = Array.from({length: 13}, (_, i): [number, number] => { const a = -0.95 + (i / 12) * 1.9; return [Math.sin(a) * TANK.r, TANK.y - 0.14 - Math.cos(a) * TANK.r]; });
    shop.plate([[-0.46, 0], [0.46, 0], [0.46, 0.05], ...arc.reverse(), [-0.46, 0.05]], 0.09, DARK, {at: [x, 0.14, 0], turn: [0, Math.PI / 2, 0]});
  }
  // 罐子：两头是鼓出来的封头，中间一节套在外面
  const dome = Array.from({length: 8}, (_, i): [number, number] => { const a = (i / 7) * (Math.PI / 2); return [TANK.r * Math.sin(a), 0.16 - 0.16 * Math.cos(a)]; });
  const tank = shop.turned([...dome, [TANK.r, 0.62], [TANK.r + 0.013, 0.62], [TANK.r + 0.013, 1.68], [TANK.r, 1.68], ...dome.map(([r, y]): [number, number] => [r, 2.3 - y]).reverse()], PAINT, {at: [TANK.x, TANK.y, 0], up: [1, 0, 0]});
  const bed = shop.box([1.95, 0.1, 0.62], PAINT, {at: [-0.16, 1.33, 0.11]});
  for (const x of [-0.85, 0.5]) shop.box([0.2, 0.14, 0.5], PAINT, {at: [x, 1.23, 0.08]});

  // 轴承座两片，轴从中间穿过去
  for (const z of [-0.14, 0.06]) {
    shop.plate([[-0.27, 0], [0.27, 0], [0.27, 0.05], [0.13, 0.12], [0.1, 0.4], [0.07, 0.49], [-0.07, 0.49], [-0.1, 0.4], [-0.13, 0.12], [-0.27, 0.05]], 0.1, PAINT, {at: [CRANK[0], 1.38, z]});
    shop.turned([[0.085, -0.075], [0.085, 0.075]], skins.brass(), {at: [CRANK[0], CRANK[1], z], up: [0, 0, 1]});
  }
  // 气缸：一圈圈散热片，两头法兰，上面的阀箱
  const fins = Array.from({length: 8}, (_, i) => { const y = 0.075 + i * 0.044; return [[0.13, y], [0.2, y], [0.2, y + 0.016], [0.13, y + 0.016]] as [number, number][]; }).flat();
  const cylinder = shop.turned([[0.19, 0], [0.19, 0.04], [0.13, 0.04], ...fins, [0.13, 0.43], [0.2, 0.43], [0.2, 0.52], [0.13, 0.56]], DARK, {at: [0.32, CRANK[1], CRANK[2]], up: [1, 0, 0]});
  const front = shop.turned([[0.2, 0], [0.2, 0.03], [0.07, 0.035], [0.06, 0.08]], DARK, {at: [0.34, CRANK[1], CRANK[2]], up: [-1, 0, 0]});
  shop.box([0.36, 0.24, 0.16], PAINT, {at: [0.56, 1.48, CRANK[2]]});
  const chest = shop.box([0.24, 0.12, 0.2], PAINT, {at: [0.68, 2.03, CRANK[2]]});
  // 滑块的上下导轨
  for (const y of [-0.095, 0.095]) shop.box([0.58, 0.036, 0.1], skins.steel(), {at: [-0.06, CRANK[1] + y, CRANK[2]]});
  for (const x of [-0.32, 0.2]) shop.box([0.05, 0.52, 0.05], PAINT, {at: [x, 1.63, CRANK[2] - 0.08]});
  // 铜管把压好的气送回罐里
  const pipe = shop.turned([[0.085, 0], [0.085, 0.03], [0.045, 0.045], [0.045, 0.08]], skins.brass(), {at: [0.93, TANK.y + TANK.r - 0.01, 0]});
  const elbow = shop.turned([[0.075, 0], [0.075, 0.025], [0.045, 0.035], [0.045, 0.07]], skins.brass(), {at: [0.68, 2.09, CRANK[2]]});
  shop.tube([[0.68, 2.1, CRANK[2]], [0.68, 2.3, CRANK[2]], [0.93, 2.3, 0.02], [0.93, 1.24, 0]], 0.032, skins.copper(), {bend: 0.09});
  // 罐子右头的出气阀，红手轮
  shop.tube([[1.1, TANK.y, 0], [1.42, TANK.y, 0], [1.42, 0.2, 0]], 0.04, DARK, {bend: 0.08});
  shop.turned([[0.07, -0.07], [0.09, 0], [0.07, 0.07]], skins.brass(), {at: [1.27, TANK.y, 0], up: [1, 0, 0]});
  shop.tube([[1.27, TANK.y, 0], [1.27, 1.06, 0]], 0.018, skins.steel());
  shop.within({at: [1.27, 1.06, 0]}, () => {
    shop.turned(circle(0.014, [0.11, 0], 12).concat([[0.124, 0]]), skins.paint(hex('#8e1f16')));
    for (let i = 0; i < 5; i += 1) shop.tube([[0, 0, 0], [Math.cos((i / 5) * TURN) * 0.11, 0, Math.sin((i / 5) * TURN) * 0.11]], 0.009, skins.paint(hex('#8e1f16')));
  });
  // 压力表的壳和接管
  shop.tube([[GAUGE[0], 0.88, 0.36], [GAUGE[0], 0.88, GAUGE[2] - 0.02], [GAUGE[0], GAUGE[1] - 0.12, GAUGE[2] - 0.02]], 0.018, skins.brass(), {bend: 0.04});
  shop.turned([[0.125, -0.05], [0.13, 0.015], [0.118, 0.026], [0.108, 0.02], [0.106, 0]], skins.brass(), {at: GAUGE, up: [0, 0, 1]});
  return {tank, bed, cylinder, front, chest, pipe, elbow};
}

/** 第二步，细节：外形一处不动，只往上加铆钉、螺栓、板缝、刻度 */
function detail(shop: Workshop, {tank, bed, cylinder, front, chest, pipe, elbow}: ReturnType<typeof shape>) {
  for (const y of [0.2, 0.655, 0.715, 1.585, 1.645, 2.1]) shop.rivets(tank.hoop(y), {size: 0.028, every: 0.074});
  // 中间那节的接缝：一条板缝，上下各一排铆钉
  shop.seam(tank.line(-0.36, 0.65, 1.65));
  for (const a of [-0.25, -0.47]) shop.rivets(tank.line(a, 0.79, 1.51), {size: 0.028, every: 0.074});
  shop.bolts(bed.top, {every: 0.26, inset: 0.05});
  shop.rivets(bed.front, {size: 0.02, every: 0.16, inset: 0.025});
  shop.bolts(cylinder.disc(0.165), {count: 10, size: 0.034});
  shop.bolts(front.disc(0.165), {count: 10, size: 0.034});
  shop.bolts(chest.top, {count: 8, size: 0.03, inset: 0.028});
  shop.bolts(chest.front, {count: 6, size: 0.024, inset: 0.024});
  shop.bolts(pipe.disc(0.066), {count: 6, size: 0.024});
  shop.bolts(elbow.disc(0.06), {count: 6, size: 0.02});
  // 油杯
  for (const [x, y, z] of [[CRANK[0], 1.87, -0.14], [CRANK[0], 1.87, 0.06], [-0.06, 1.89, CRANK[2]]] as V3[]) shop.turned([[0.016, 0], [0.016, 0.03], [0.034, 0.045], [0.034, 0.1], [0.026, 0.115], [0.01, 0.125]], skins.brass(), {at: [x, y, z]});
  // 表盘：41 格刻度
  shop.within({at: GAUGE, up: [0, 0, 1]}, () => shop.turned([[0.107, 0], [0.107, 0.004]], skins.plain(hex('#d9cfb8'), 0.5)));
  for (let i = 0; i <= 40; i += 1) shop.within({at: GAUGE, turn: [0, 0, dial(i / 4)]}, () => shop.box([i % 4 ? 0.0018 : 0.003, i % 4 ? 0.01 : 0.017, 0.001], skins.plain([0.01, 0.01, 0.01]), {at: [0, 0.092, 0.0045], round: 0}));
}
/** 压力对应表盘上转多少，0 在左下，10 在右下 */
const dial = (pressure: number) => mix(2.36, -2.36, pressure / 10);

/** 皮带绕着飞轮往上走，出了画面。还回轮廓，以及沿着它走到 s（米）时在哪、朝哪 */
function belt() {
  const [far, small] = [[-1.5, 2.2], 0.3];
  const long = Math.hypot(far[0]!, far[1]!);
  const way = Math.atan2(far[1]!, far[0]!);
  const open = Math.acos((WHEEL - small) / long);   // 皮带从哪个角度离开轮子
  const loop = (extra: number) => {
    const arc = (at: number[], r: number, from: number, to: number) => Array.from({length: 41}, (_, i): [number, number] => { const a = mix(from, to, i / 40); return [at[0]! + Math.cos(a) * (r + extra), at[1]! + Math.sin(a) * (r + extra)]; });
    return [...arc([0, 0], WHEEL, way + open, way + TURN - open), ...arc(far, small, way - open, way + open)];
  };
  const middle = loop(0.006);
  const run = [0];
  for (let i = 1; i <= middle.length; i += 1) run.push(run[i - 1]! + Math.hypot(middle[i % middle.length]![0] - middle[i - 1]![0], middle[i % middle.length]![1] - middle[i - 1]![1]));
  const total = run[middle.length]!;
  return {
    outline: loop(0.012), hole: loop(0), total,
    at(s: number) {
      const x = ((s % total) + total) % total;
      const i = run.findIndex(y => y > x) - 1;
      const [a, b] = [middle[i]!, middle[(i + 1) % middle.length]!];
      const u = (x - run[i]!) / (run[i + 1]! - run[i]!);
      return {x: mix(a[0], b[0], u), y: mix(a[1], b[1], u), turn: Math.atan2(b[1] - a[1], b[0] - a[0])};
    },
  };
}

export const world: World<Path> = {
  story: {
    title: '压气', description: '连杆推一下，表针跳一格。从整台机器推到一颗铆钉。',
    beats: [{id: 'whole', seconds: 2.4, label: '整台机器在转'}, {id: 'work', seconds: 2.6, label: '贴近连杆和滑块'}, {id: 'rivet', seconds: 3, label: '推到压力表和铆钉跟前'}],
    words: {}, narration: [],
    sound: {
      layers: [{kind: 'rumble', from: ['whole', 0], to: ['rivet', 1], gain: 0.35}, {kind: 'hum', from: ['whole', 0], to: ['rivet', 1], gain: 0.2}],
      hits: Array.from({length: 10}, (_, i) => ({kind: i % 2 ? 'knock' as const : 'thud' as const, at: ['whole', ((i + 0.6) * 0.8) / 2.4] as const, gain: 0.35})),
      sprinkles: [{kind: 'ticks', from: ['rivet', 0], to: ['rivet', 1], perSecond: 4, gain: 0.2}], pads: [{from: ['whole', 0], to: ['rivet', 1], notes: [82, 123, 196], gain: 0.35}],
    },
  },
  air,
  look: cinema({
    grade: {...studio, exposure: 1.08, bloom: 0.22, bloomFrom: 1.5, contrast: 1.1, vignette: 0.28, grain: 0.012, contact: 1, shutter: 0.4},
    air,
    extras: () => ({focus: (path, t) => {
      const {eye, look} = path.cameraAt(t);
      return {distance: Math.hypot(...eye.map((x, i) => x - look[i]!)), blur: mix(0.12, 0.35, ease(3.4, 6, t))};
    }}),
  }),
  createPath: timeline => ({
    timeline, cameraAt: follow(timeline, createRig(timeline, camera), () => [0, 0, 0]), lightAt: () => night, subjectAt: () => CRANK,
    lampsAt: () => [
      {at: [-1.7, 3.1, 2.3], aim: [0, 1.15, 0], color: [1, 0.76, 0.5], power: 13, size: 0.5, beam: 100},
      {at: [2.5, 2.7, -1.2], aim: [0, 1.2, 0], color: [0.5, 0.7, 1], power: 9, size: 0.9, beam: 90},
      {at: [1.6, 1.5, 2.2], aim: [0.2, 1, 0.3], color: [1, 0.85, 0.7], power: 1.2, size: 0.8},
    ],
  }),

  build(stage) {
    const {three} = stage;
    const floor = createFloor(stage, {
      color: [0.085, 0.08, 0.074], wet: 0.25, rough: 0.7, height: 0,
      // 水泥地：深浅不一，隔一段一道缝，几摊油渍
      surface: 'vec2 slab = abs(fract(p*.5 + .27) - .5); albedo *= (.5 + grain.r)*(1. - .75*step(.4965, max(slab.x, slab.y))); float oil = smoothstep(.52, .7, grain.g); albedo *= 1. - .6*oil; wet *= oil;',
    });
    const wall = createSolids(stage, {geometry: new three.PlaneGeometry(12, 6), ...brick({color: hex('#6b4a3c'), scale: 1.5})});
    wall.place(0, [0, 3, -1.75]);

    const shop = createWorkshop(stage, {size: 2.6});
    detail(shop, shape(shop));
    const body = shop.build();

    // 会动的几件。每件都把转轴放在原点上拼
    shop.turned([[0.05, -0.8], [0.05, -0.02]], skins.steel(), {up: [0, 0, 1]});
    shop.within({at: [0, 0, -0.66], up: [0, 0, 1]}, () => {
      const red = skins.paint(hex('#641d15'));
      shop.turned([[WHEEL - 0.085, -0.06], [WHEEL - 0.01, -0.066], [WHEEL - 0.01, 0.066], [WHEEL - 0.085, 0.06], [WHEEL - 0.085, -0.06]], red);
      shop.turned([[WHEEL - 0.02, -0.066], [WHEEL, -0.066], [WHEEL, 0.066], [WHEEL - 0.02, 0.066], [WHEEL - 0.02, -0.066]], skins.steel());
      const hub = shop.turned([[0.07, -0.1], [0.12, -0.09], [0.14, 0], [0.12, 0.09], [0.07, 0.1]], red);
      shop.bolts(hub.disc(0.095), {count: 6, size: 0.026});
      for (let i = 0; i < 6; i += 1) shop.within({turn: [0, (i / 6) * TURN, 0]}, () => shop.tube([[0.1, 0, 0], [0.3, 0, 0.06], [0.48, 0, 0.05], [WHEEL - 0.06, 0, 0]], [0.045, 0.028, 0.034], red));
    });
    // 曲柄盘：带一块配重，销子在 +x
    shop.plate([...Array.from({length: 13}, (_, i): [number, number] => { const a = 2 + (i / 12) * 2.28; return [Math.cos(a) * 0.23, Math.sin(a) * 0.23]; }), [0.05, -0.1], [0.17, -0.07], [0.22, 0], [0.17, 0.07], [0.05, 0.1]], 0.06, DARK, {at: [0, 0, -0.07]});
    shop.turned([[0.032, -0.09], [0.032, 0.045], [0.05, 0.045], [0.05, 0.062]], skins.steel(), {at: [THROW, 0, 0], up: [0, 0, 1]});
    const wheel = shop.build();

    shop.plate([...circle(0.075).slice(3, -2), [0.16, -0.034], [ROD - 0.12, -0.026], ...Array.from({length: 15}, (_, i): [number, number] => { const a = -2.3 + (i / 14) * 4.6; return [ROD + Math.cos(a) * 0.055, Math.sin(a) * 0.055]; }), [ROD - 0.12, 0.026], [0.16, 0.034]], 0.045, skins.steel([0.36, 0.35, 0.33]));
    for (const [x, r] of [[0, 0.05], [ROD, 0.036]] as const) shop.turned([[r, -0.032], [r, 0.032]], skins.brass(), {at: [x, 0, 0], up: [0, 0, 1]});
    shop.box([0.3, 0.02, 0.05], DARK, {at: [0.3, 0, 0], round: 0.004});
    const rod = shop.build();

    const block = shop.box([0.15, 0.13, 0.13], DARK);
    shop.bolts(block.right, {count: 4, size: 0.02, inset: 0.025});
    for (const y of [-0.07, 0.07]) shop.box([0.17, 0.018, 0.11], skins.brass(), {at: [0, y, 0]});
    shop.turned([[0.028, 0], [0.028, 0.09], [0.02, 0.095]], skins.steel(), {up: [0, 0, 1]});
    shop.tube([[0.06, 0, 0], [0.62, 0, 0]], 0.022, skins.steel([0.62, 0.61, 0.6]));
    shop.turned([[0.04, 0], [0.04, 0.04]], skins.steel(), {at: [0.08, 0, 0], up: [1, 0, 0], sides: 6});
    const slider = shop.build({dust: 0});

    // 皮带，和带上那几排随着走的扣子
    const {outline, hole, total, at} = belt();
    shop.plate(outline, 0.11, skins.plain(hex('#5b3a22'), 0.75), {holes: [hole], round: 0.002});
    const strap = shop.build();
    for (let i = 0; i < 4; i += 1) shop.box([0.05, 0.008, 0.012], skins.steel(), {at: [0, 0, (i - 1.5) * 0.026]});
    const lace = shop.build({count: 3, dust: 0});

    shop.plate([[-0.004, -0.03], [0.004, -0.03], [0.0015, 0.09], [-0.0015, 0.09]], 0.002, skins.plain([0.012, 0.01, 0.01], 0.4), {round: 0.0004});
    shop.turned([[0.011, 0], [0.011, 0.006], [0.007, 0.009]], skins.brass(), {up: [0, 0, 1]});
    const needle = shop.build({dust: 0, grime: 0});

    const print = new three.Group();
    print.position.set(GAUGE[0], GAUGE[1], GAUGE[2] + 0.0062);
    const marks = [0, 2, 4, 6, 8, 10].map(n => {
      const text = createText(three, {text: String(n), size: 24, color: [0.012, 0.011, 0.01], weight: 600, family: 'serif', align: 'center', sharp: 4});
      text.mesh.scale.setScalar(0.00075);
      text.mesh.position.set(-Math.sin(dial(n)) * 0.067, Math.cos(dial(n)) * 0.067 - 0.0065, 0);
      print.add(text.mesh);
      return text;
    });

    strap.place(0, [CRANK[0], CRANK[1], CRANK[2] - 0.66]);
    for (const one of [wall, body, strap]) one.commit();
    const parts = [floor, wall, body, wheel, rod, slider, strap, lace, needle, ...marks];
    return {
      objects: [floor.mesh, print, ...[wall, body, wheel, rod, slider, strap, lace, needle].map(one => one.mesh)],
      update(_, t) {
        const a = angleAt(t), x = slideAt(a);
        const pin: V3 = [CRANK[0] + THROW * Math.cos(a), CRANK[1] + THROW * Math.sin(a), CRANK[2]];
        wheel.place(0, CRANK, [1, 1, 1], [0, 0, a]);
        rod.place(0, pin, [1, 1, 1], [0, 0, Math.atan2(CRANK[1] - pin[1], x - pin[0])]);
        slider.place(0, [x, CRANK[1], CRANK[2]]);
        for (let i = 0; i < 3; i += 1) {
          const {x: bx, y: by, turn} = at(a * WHEEL + (i / 3) * total);   // 皮带不打滑：轮子转过多少，带子就走多少
          lace.place(i, [CRANK[0] + bx, CRANK[1] + by, CRANK[2] - 0.66], [1, 1, 1], [0, 0, turn]);
        }
        needle.place(0, [GAUGE[0], GAUGE[1], GAUGE[2] + 0.01], [1, 1, 1], [0, 0, dial(pressureAt(t))]);
        for (const one of [wheel, rod, slider, lace, needle]) one.commit();
      },
      resize: floor.setSize,
      dispose() { for (const one of parts) one.dispose(); },
    };
  },
};
