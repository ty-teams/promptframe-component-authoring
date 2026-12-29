/**
 * 一艘跑了三十年的旧货轮，三个机位：贴着船壳看漆和锈，迎着船头看浪花，远远地在水汽里看它走。
 * 想看的是质感从哪儿来：
 *   漆  weathered 一种材质管整条船。锈水从板缝往下流，水线一圈是脏的、湿的；光从船头斜着擦过来，板子的鼓凹和铆钉才看得见
 *   水  createSea 的 spray，船头的白浪、水花、水面上的泡沫都跟着船速走
 *   空气 近处几乎没有，远处才化进天里；远的那个镜头水汽更浓，是 lightAt 里的 air 换的
 * 换成别的：船身改 HULL 那几个函数，甲板上的东西在 createDeck 里一行一件。
 */
import {cinema, studio} from '../stage/cinema';
import {add, clamp01, ease, hex, mix, type V3} from '../stage/maths';
import {createSea, createSwell, halfBeam} from '../stage/sea';
import {createSky} from '../stage/sky';
import {createShadow, createSolids} from '../stage/solids';
import {weathered} from '../stage/surfaces';
import {createShots, hourLight} from '../stage/timeline';
import type {Stage, World} from '../stage/types';
import {createWorkshop, skins} from '../stage/workshop';

/** 一个单位一米，船头朝 -z，吃水线在 y = 0 */
const SHIP = {length: 92, beam: 13.6, entry: 0.72};
const SPEED = 6.8;
const swell = createSwell({height: 1.1, from: 205});
const boat = (t: number): [number, number] => [0, -SPEED * t];

// ---------------------------------------------------------------- 船身。u：船头 0，船尾 1；v：船底 0，船舷 1
const FORE = 0.17, POOP = 0.8;
const deckAt = (u: number) => 4.6 + 1.5 * clamp01((0.36 - u) / 0.36) ** 2 + 0.7 * clamp01((u - 0.7) / 0.3) ** 2;
/** 船舷顶：首楼、尾楼高出一层，中间只有矮矮的舷墙 */
const topAt = (u: number) => deckAt(u) + mix(1, 2.7, Math.max(1 - ease(FORE - 0.012, FORE + 0.012, u), ease(POOP - 0.012, POOP + 0.012, u)));
const HULL = (u: number, v: number, side: number): V3 => {
  const y = mix(-3.2, topAt(u), v), over = clamp01(y / 7);
  const wide = halfBeam(u * SHIP.length, SHIP) * (1 - 0.42 * clamp01((u - 0.86) / 0.14) ** 2 * (1 - 0.6 * over));
  const flare = (1.9 * over ** 1.6 + 0.25 * over) * (1 - u) ** 7 * clamp01(u * 30);                              // 船头往上往外张
  const under = y < 0 ? Math.sqrt(Math.max(0, 1 - (y / 4.4) ** 2)) : 1;
  const rake = 5.2 * (y > 0 ? over ** 0.9 : y * 0.1) * (1 - u) ** 9 + 2.6 * over * Math.max(0, u - 0.93) / 0.07;    // 船头前倾，船尾往后挑
  return [side * (wide * under + flare), y, (u - 0.5) * SHIP.length + (u < 0.5 ? -rake : rake)];
};

export const world: World = {
  story: {
    title: '旧货轮', description: '跑了三十年的货轮，三个机位：近看漆和锈，迎面看浪花，远看它走进水汽里。',
    beats: [{id: 'near', seconds: 3, label: '贴着船壳'}, {id: 'bow', seconds: 3.4, label: '迎着船头'}, {id: 'far', seconds: 3.6, label: '走进水汽里'}],
    words: {}, narration: [],
    sound: {
      spaces: [{from: ['near', 0], kind: 'field'}],
      layers: [{kind: 'waves', from: ['near', 0], to: ['far', 1], gain: 0.8}, {kind: 'rumble', from: ['near', 0], to: ['bow', 1], gain: 0.5}, {kind: 'wind', from: ['bow', 0], to: ['far', 1], gain: 0.6}],
      hits: [{kind: 'splash', at: ['bow', 0.12], gain: 0.6}, {kind: 'splash', at: ['bow', 0.62], gain: 0.5}],
      sprinkles: [], pads: [{from: ['near', 0], to: ['far', 1], notes: [73.4, 110, 164.8], gain: 0.5}],
    },
  },
  air: {haze: 1 / 5200, thick: 260, veil: 0.7, disc: 1, stars: 0},
  look: cinema({grade: {...studio, exposure: 0.98, contrast: 1.12, bloom: 0.28, bloomFrom: 1.5, vignette: 0.12, saturation: 0.94, grain: 0.012, shutter: 0.4, contact: 0.7}}),
  createPath(timeline) {
    // 机位都写成离船多远，跟着船一起走
    const rig = createShots(timeline, [
      {beat: 'near', at: 0, from: {eye: [11.6, 2.3, -26], look: [5.2, 3.1, -35.5], fov: 40}, to: {eye: [12.4, 2.6, -20], look: [5.6, 3, -30.5], fov: 40}},
      {beat: 'bow', at: 0, from: {eye: [17, 3.1, -76], look: [0.6, 5.6, -38], fov: 38}, to: {eye: [20, 3.6, -68], look: [1, 5.8, -33], fov: 38}},
      {beat: 'far', at: 0, from: {eye: [430, 7, -250], look: [0, 13, -2], fov: 13}, to: {eye: [430, 7, -232], look: [0, 13, 4], fov: 13}},
    ]);
    return {
      timeline, subjectAt: t => [boat(t)[0], 4, boat(t)[1]],
      // 位置照 seenFrom 那一刻的船算：机位和船一起走，运动模糊只算机位自己动的那一点，船壳才是清楚的
      cameraAt(t, seenFrom = t) {
        const pose = rig(t), [x, z] = boat(seenFrom), away = pose.shot === 2;
        const bob = away ? 0 : 0.6 * swell.heightAt(x + pose.eye[0], z + pose.eye[2], t, 6);                      // 近处的机位跟着浪起伏
        return {...pose, up: [0.01 * Math.sin(t * 1.3), 1, 0], eye: add(pose.eye, [x, bob, z]), look: add(pose.look, [x, 0, z]), near: away ? 20 : 0.3, far: 12000};
      },
      // 远的那个镜头隔着四百多米的水汽
      lightAt: t => ({...hourLight(16.4, 38), ...(t >= timeline.when('far') ? {air: {haze: 1 / 760, thick: 45}} : {})}),
    };
  },
  build(stage) {
    const {three} = stage;
    const sky = createSky(three, stage.noise, stage.air);
    const sea = createSea(stage, {swell, boats: 1, spray: true, deep: [0.004, 0.024, 0.036]});
    const ship = createShip(stage);
    const shadow = createShadow(stage, ship.solids, {center: [0, 0, 0], reach: 34, size: 2048, soft: 0.02});
    shadow.cover(sea, ...ship.solids);
    return {
      objects: [sky.mesh, sea.mesh, shadow.mesh, ship.group],
      update(path, t) {
        const {at, turn} = swell.ride(boat, SHIP.length, t), {shot} = path.cameraAt(t);
        ship.group.position.set(...at);
        ship.group.rotation.set(...turn);
        ship.group.updateMatrixWorld();
        sea.update({boats: [{track: boat, ...SHIP}]}, t);
        shadow.refresh(add(at, [0, 4, [-26, -26, 0][shot ?? 0]!]));
      },
      dispose() { for (const part of [sky, sea, ship, shadow]) part.dispose(); },
    };
  },
};

function createShip(stage: Stage) {
  const {three} = stage;
  /** 一张曲面，法线朝外 */
  const sheet = (nu: number, nv: number, at: (u: number, v: number) => V3, flip: boolean) => {
    const spots: number[] = [], faces: number[] = [];
    for (let i = 0; i <= nu; i += 1) for (let j = 0; j <= nv; j += 1) spots.push(...at((i / nu) ** 1.5, j / nv));    // 船头的点密一些
    for (let i = 0; i < nu; i += 1) for (let j = 0; j < nv; j += 1) { const k = i * (nv + 1) + j, m = k + nv + 1; faces.push(...(flip ? [k, m, k + 1, k + 1, m, m + 1] : [k, k + 1, m, k + 1, m + 1, m])); }
    const geometry = new three.BufferGeometry();
    geometry.setAttribute('position', new three.Float32BufferAttribute(spots, 3));
    geometry.setIndex(faces);
    geometry.computeVertexNormals();
    return geometry;
  };
  const steel = weathered({color: hex('#26333c'), plate: [6.2, 1.55], wear: 0.5, rust: 0.75, rivet: 0.045, water: {paint: hex('#64231a'), top: 1.05, high: 1.5}});
  const sides = [-1, 1].map(side => createSolids(stage, {...steel, thin: true, geometry: sheet(150, 26, (u, v) => HULL(u, v, side), side < 0)}));
  const stern = createSolids(stage, {...steel, thin: true, geometry: sheet(1, 16, (i, j) => { const p = HULL(1, 1, j < 0.5 ? -1 : 1), s = Math.abs(j * 2 - 1); return [p[0] * s ** 0.5, mix(mix(-1.4, p[1], s ** 2.4), p[1], i), mix(p[2] - 1.6 * (1 - s), p[2], i)]; }, true)});
  const deck = createDeck(stage);
  const solids = [...sides, stern, ...deck];
  for (const one of solids) one.commit();
  return {solids, group: new three.Group().add(...solids.map(one => one.mesh)), dispose() { for (const one of solids) one.dispose(); }};
}

/** 甲板和上面的一切。两批料：刷漆的大件（也会长锈），和管子、绞车、绳索 */
function createDeck(stage: Stage) {
  const shop = createWorkshop(stage, {size: 9});
  const at = (u: number) => (u - 0.5) * SHIP.length;
  const [white, buff, floor, green, dark] = [skins.paint(hex('#cfc8b8')), skins.paint(hex('#a8814a')), skins.paint(hex('#5a3327')), skins.paint(hex('#46564c')), skins.paint(hex('#23282b'))];
  const [iron, steel, black] = [skins.iron(), skins.steel([0.3, 0.29, 0.27]), skins.plain([0.012, 0.014, 0.016], 0.16)];
  const half = (u: number) => HULL(u, (deckAt(u) + 3.2) / (topAt(u) + 3.2), 1)[0] - 0.12;                         // 甲板那个高度上，船有多宽

  // 甲板：一段段的板，首楼、尾楼高一层
  const slab = (from: number, to: number, lift: number) => {
    const n = 14;
    shop.loft(Array.from({length: n + 1}, (_, i) => { const u = mix(from, to, i / n); return {at: [0, deckAt(u) + lift - 0.1, HULL(u, 0.8, 1)[2]] as V3, wide: Math.max(0.3, half(u) * 2), tall: 0.2, square: 12}; }), floor);
  };
  slab(0.012, FORE, 1.7);
  slab(FORE, POOP, 0);
  slab(POOP, 0.995, 1.7);
  for (const [u, lift] of [[FORE, 0.85], [POOP, 0.85]] as const) shop.box([half(u) * 2 - 0.7, 1.75, 0.16], white, {at: [0, deckAt(u) + lift, at(u)]});

  // 货舱口：围板、盖板、一圈压条
  for (const [u, long] of [[0.27, 11], [0.42, 12], [0.63, 12]] as const) {
    const y = deckAt(u);
    const wall = shop.box([7.4, 1.3, long], green, {at: [0, y + 0.6, at(u)]});
    for (let i = 0; i < 6; i += 1) shop.box([7.7, 0.18, long / 6 - 0.08], buff, {at: [0, y + 1.34, at(u) + ((i + 0.5) / 6 - 0.5) * long]});
    for (const side of [wall.left, wall.right]) shop.rivets(side, {size: 0.07, every: 0.7});
  }

  // 两根桅杆：每根四条吊杆，底下是绞车和小房子
  for (const u of [0.345, 0.525]) {
    const [y, z] = [deckAt(u), at(u)];
    shop.box([5.2, 2.3, 2.4], white, {at: [0, y + 1.15, z]});
    shop.turned([[0.42, 0], [0.36, 9], [0.24, 15.5]], buff, {at: [0, y + 2, z]});
    shop.box([5.4, 0.3, 0.5], buff, {at: [0, y + 13.2, z]});
    shop.turned([[0.12, 0], [0.05, 4.5]], buff, {at: [0, y + 17, z]});
    for (const side of [-1, 1]) for (const way of [-1, 1]) {
      const [foot, tip]: [V3, V3] = [[side * 1.1, y + 2.5, z + way * 0.9], [side * 2.3, y + 5.4, z + way * 8.4]];
      shop.tube([foot, tip], [0.16, 0.2, 0.11], buff);
      shop.tube([tip, [side * 2.4, y + 13.3, z]], 0.022, iron);
      shop.tube([tip, [side * 5.6, y + 1.1, z + way * 6.2]], 0.018, iron);
      shop.turned([[0.3, -0.75], [0.3, -0.7], [0.17, -0.68], [0.17, 0.68], [0.3, 0.7], [0.3, 0.75]], iron, {at: [side * 1.5, y + 2.75, z + way * 0.75], up: [1, 0, 0]});
      shop.box([0.5, 0.55, 0.8], green, {at: [side * 0.55, y + 2.6, z + way * 0.75]});
    }
    for (const side of [-1, 1]) for (const lean of [-2.4, 0, 2.4]) shop.tube([[side * 5.9, y + 0.9, z + lean], [side * 0.3, y + 15.6, z]], 0.025, iron);
    // 通风筒：弯脖子的大喇叭
    for (const side of [-1, 1]) {
      shop.tube([[side * 3.7, y, z + 1.6], [side * 3.7, y + 2.2, z + 1.6], [side * 3.7, y + 2.75, z + 1.1]], [0.26, 0.27, 0.3], white, {bend: 0.3});
      shop.turned([[0.3, 0], [0.52, 0.34], [0.5, 0.36], [0.26, 0.02], [0.3, 0]], white, {at: [side * 3.7, y + 2.75, z + 1.1], up: [0, 0.25, -1]});
    }
  }

  // 沿着甲板跑的管子：法兰、阀门、一个个小支架
  for (const side of [-1, 1]) for (const [k, r] of [0.13, 0.085, 0.06].entries()) {
    const x = side * (4.75 + k * 0.36), run: V3[] = [0.265, 0.34, 0.42, 0.56, 0.7, 0.785].map(u => [x, deckAt(u) + 0.42, at(u)]);
    shop.tube(run, r, [green, skins.paint(hex('#7a2b20')), white][k]!);
    for (let u = 0.28; u < 0.78; u += 0.052) {
      const y = deckAt(u);
      shop.box([0.1, 0.4, 0.12], iron, {at: [x, y + 0.2, at(u)]});
      if (k === 0) shop.turned([[r * 1.75, -0.05], [r * 1.75, 0.05]], iron, {at: [x, y + 0.42, at(u) + 0.6], up: [0, 0, 1]});
    }
    for (const u of [0.3, 0.5, 0.72]) if (k < 2) {
      shop.turned([[0.1, 0], [0.1, 0.24], [0.04, 0.27], [0.04, 0.48]], iron, {at: [x, deckAt(u) + 0.42, at(u)]});
      shop.add(new stage.three.TorusGeometry(0.17, 0.025, 8, 24).rotateX(Math.PI / 2), skins.paint(hex('#9c2f1e')), {at: [x, deckAt(u) + 0.92, at(u)]});
    }
  }

  shop.tube(Array.from({length: 12}, (_, i) => HULL(0, i / 11, 1)), 0.11, dark, {bend: 0});                          // 船头尖上的包边

  // 首楼：锚机、带缆桩、导缆孔；船壳外挂着锚
  const [fy, fz] = [deckAt(0.09) + 1.7, at(0.09)];
  shop.box([3.4, 0.35, 2.2], iron, {at: [0, fy + 0.17, fz]});
  shop.turned([[0.62, -1.5], [0.62, -1.38], [0.34, -1.34], [0.34, -0.5], [0.62, -0.46], [0.62, 0.46], [0.34, 0.5], [0.34, 1.34], [0.62, 1.38], [0.62, 1.5]], green, {at: [0, fy + 0.95, fz], up: [1, 0, 0]});
  shop.turned([[0.2, 0], [0.16, 6.2], [0.07, 6.3]], buff, {at: [0, fy, fz + 3.4]});
  for (const u of [0.07, 0.13, 0.22, 0.5, 0.74, 0.86, 0.95]) for (const side of [-1, 1]) for (const step of [-0.35, 0.35]) {
    const y = deckAt(u) + (u < FORE || u > POOP ? 1.7 : 0);
    shop.turned([[0.17, 0], [0.17, 0.62], [0.23, 0.64], [0.23, 0.72]], dark, {at: [side * (half(u) - 0.75), y, at(u) + step]});
  }
  for (const side of [-1, 1]) {
    const [u, v] = [0.052, 0.8], here = HULL(u, v, side), next = HULL(u + 0.01, v, side), up = HULL(u, v + 0.05, side);
    const out = new stage.three.Vector3(...add(next, here.map(x => -x) as V3)).cross(new stage.three.Vector3(...add(up, here.map(x => -x) as V3))).normalize().multiplyScalar(-side);
    if (out.x * side < 0) out.negate();
    const way = out.toArray() as V3, off = (d: number, y: number, z = 0): V3 => [here[0] + way[0] * d, here[1] + way[1] * d + y, here[2] + way[2] * d + z];
    shop.turned([[0.34, -0.12], [0.56, -0.12], [0.5, 0.12], [0.34, 0.12], [0.34, -0.12]], dark, {at: off(0.05, 0), up: way});                  // 锚链孔
    shop.tube([off(0.18, 0.1), off(0.26, -1.55)], 0.13, iron);
    shop.tube([off(0.26, -1.55, -0.62), off(0.26, -1.55, 0.62)], 0.24, iron);
    for (const z of [-0.46, 0.46]) shop.tube([off(0.26, -1.55, z), off(0.34, -0.5, z * 1.35)], [0.24, 0.05], iron);                          // 两个锚爪朝上贴着船壳
  }

  // 船尾三层楼、烟囱、救生艇
  const base = deckAt(0.89) + 1.7, z = at(0.885);
  const tiers: [number, number, number, number][] = [[11.2, 2.5, 12.5, 0], [9.4, 2.5, 9.6, -0.8], [8.2, 2.5, 6.4, -1.9]];
  tiers.forEach(([w, h, d, shift], i) => {
    const y = base + i * 2.55;
    const house = shop.box([w, h, d], white, {at: [0, y + h / 2, z + shift], round: 0.12});
    shop.box([w + 1.5, 0.12, d + 1.3], floor, {at: [0, y + h + 0.03, z + shift]});
    for (const side of [house.left, house.right]) shop.panels(side, {columns: 4, rivet: 0.05, every: 0.5});
    const across = i === 2 ? 7 : 5;
    for (let k = 0; k < across; k += 1) shop.box([i === 2 ? 0.86 : 0.55, i === 2 ? 0.95 : 0.55, 0.1], black, {at: [((k + 0.5) / across - 0.5) * (w - 0.5), y + h * 0.58, z + shift - d / 2 - 0.01], round: 0.06});
    for (const side of [-1, 1]) for (let k = 0; k < 4; k += 1) shop.turned([[0.26, -0.06], [0.34, -0.06], [0.34, 0.05], [0.26, 0.05], [0.26, -0.06]], iron, {at: [side * (w / 2 + 0.02), y + h * 0.6, z + shift + ((k + 0.5) / 4 - 0.5) * d * 0.86], up: [1, 0, 0]});
    for (const side of [-1, 1]) for (let k = 0; k < 4; k += 1) shop.turned([[0.27, 0], [0.27, 0.02]], black, {at: [side * (w / 2), y + h * 0.6, z + shift + ((k + 0.5) / 4 - 0.5) * d * 0.86], up: [side, 0, 0]});
  });
  shop.box([13.4, 0.16, 2.2], white, {at: [0, base + 5.1, z - 3.9]});
  for (const side of [-1, 1]) shop.box([0.12, 1, 2.2], white, {at: [side * 6.64, base + 5.6, z - 3.9]});
  shop.loft([[0, 3.2, 2.3], [2.4, 3, 2.2], [5.4, 2.8, 2.05]].map(([y, tall, wide]) => ({at: [0, base + 5.1 + y!, z + 2.6 + y! * 0.12] as V3, wide: wide!, tall: tall!, square: 2.4})), dark);
  shop.loft([[2.3, 3.08, 2.26], [3.6, 2.98, 2.18]].map(([y, tall, wide]) => ({at: [0, base + 5.1 + y!, z + 2.6 + y! * 0.12] as V3, wide: wide!, tall: tall!, square: 2.4})), buff);
  shop.turned([[0.16, 0], [0.1, 7.5]], buff, {at: [0, base + 7.7, z - 2.6]});
  shop.box([2.6, 0.12, 0.2], white, {at: [0, base + 12.6, z - 2.6]});
  for (const side of [-1, 1]) {
    const x = side * 5.5, y = base + 3.6;
    shop.loft([[-3.1, 0.12, 0.5], [-2.2, 1.35, 1], [0, 1.75, 1.15], [2.2, 1.35, 1], [3.1, 0.12, 0.5]].map(([d, wide, tall]) => ({at: [x, y + 0.9, z + 2.4 + d!] as V3, wide: wide!, tall: tall!, square: 2})), white);
    for (const d of [-2, 2]) shop.tube([[x - side * 0.9, y - 1, z + 2.4 + d], [x - side * 0.9, y + 1.6, z + 2.4 + d], [x, y + 2.5, z + 2.4 + d], [x + side * 0.35, y + 2.3, z + 2.4 + d]], 0.09, buff, {bend: 0.7});
  }

  // 栏杆：立柱加三道横杆，只有首楼、尾楼和楼上有
  const rail = (points: V3[]) => {
    for (const h of [0.35, 0.68, 1.02]) shop.tube(points.map(p => add(p, [0, h, 0])), h > 1 ? 0.03 : 0.018, white, {bend: 0.05});
    for (let i = 1; i < points.length; i += 1) { const [a, b] = [points[i - 1]!, points[i]!], n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[2] - a[2]) / 1.6)); for (let k = 0; k < n; k += 1) { const u = k / n, p = a.map((x, m) => mix(x, b[m]!, u)) as V3; shop.tube([p, add(p, [0, 1.02, 0])], 0.026, white); } }
  };
  tiers.slice(0, 2).forEach(([w, h, d, shift], i) => { const [x, y, f, b] = [w / 2 + 0.7, base + i * 2.55 + h + 0.09, z + shift - d / 2 - 0.6, z + shift + d / 2 + 0.6]; rail([[-x, y, b], [-x, y, f], [x, y, f], [x, y, b]]); });
  for (const side of [-1, 1]) rail(Array.from({length: 7}, (_, i) => { const u = mix(FORE - 0.01, POOP + 0.19, i / 6); return u; }).filter(u => u > POOP).map(u => [side * (half(u) + 0.05), topAt(u), at(u)] as V3));
  shop.tube([[0, fy + 6, fz + 3.4], [0, deckAt(0.345) + 21, at(0.345)], [0, deckAt(0.525) + 21, at(0.525)], [0, base + 15, z - 2.6]], 0.02, iron, {bend: 0});
  shop.box([0.5, 0.35, 0.5], steel, {at: [0, fy + 6.3, fz + 3.4]});
  return [shop.build({wear: 0.6, grime: 0.45, dust: 0.1, surface: weathered({plate: [2.4, 1.25], wear: 0.35, rust: 0.7}).surface}) as ReturnType<typeof createSolids>];
}
