/**
 * 扎进峡湾：一架红色的水上飞机在云上平飞，翻过身来头朝下钻进云缝，贴着一圈瀑布掉进峡湾，浮筒擦着水从帆船旁边掠过去，再拉起来。
 * 镜头像挂在它身后的一个座位上，跟着一起翻、一起扎，不切。
 *
 * 适合：速度、冒险、从高处一头扎进细节里；飞行、鸟、滑雪、过山车；一段铺垫以后要提一口气的地方。
 * 别用：要看清一样东西的结构、要慢慢讲道理的时候；晕动的观众多、连着好几段都在动的片子里，只放一段。
 *
 * 几个亮点，都能单独拿走：
 *   翻身和俯冲          stage/flight.ts。这里只写 ROUTE 一条路线，怎么歪、什么时候倒过来都是算的
 *   镜头换座位          createPath 的 seats：平飞时远远跟着，俯冲时凑近，掠水时绕到侧面，看清飞机和人
 *   钻云缝              weather 的 hole 跟着飞机走，云在两边擦过去，永远不会糊一整屏
 *   近看不像玩具的飞机   dive/plane.ts，蒙布、铆钉、油烟、虚成一圈的螺旋桨、迎风抖的围巾，飞行员会扭头
 *   山、瀑布、松树       dive/fjord.ts          海鸥   dive/gulls.ts
 *   浮筒擦水            sea.ts 的 spray，每只浮筒当一条船，离水就自己没有了
 * 只要其中一个：飞机、海鸥、峡湾都是一个文件一个函数，拿走那个文件就行；gulls.ts 要连 plane.ts 一起拿。
 */
import {createBillow, type Billow} from '../../stage/billow';
import {cinema, studio} from '../../stage/cinema';
import {createFlight, type Flight} from '../../stage/flight';
import {clamp01, curve, hex, mix3, type V3} from '../../stage/maths';
import {createSea, createSwell} from '../../stage/sea';
import {createSky} from '../../stage/sky';
import {createShadow, createSolids, type Solids} from '../../stage/solids';
import {hourLight, type Timeline} from '../../stage/timeline';
import type {Path, World} from '../../stage/types';
import {createFjord, FALLS, landAt} from './fjord';
import {createGulls} from './gulls';
import {createPlane} from './plane';

// ------------------------------------------------------------ 路线：平飞、扎下去、改平、掠水、拉起来
const ROUTE: [number, V3][] = [
  [0, [-70, 341, 172]], [1, [-41, 347, 98]], [2, [-11, 353, 24]], [2.5, [-2, 353, -16]], [3, [2, 333, -58]], [3.5, [4, 290, -98]], [4, [5, 231, -128]], [4.5, [5, 163, -150]], [5, [4, 92, -176]],
  [5.5, [3, 33, -224]], [6, [1.5, 7.4, -290]], [6.4, [0.8, 2.75, -342]], [6.9, [0, 2.4, -406]], [7.4, [0, 2.6, -466]], [7.9, [2.5, 6.2, -524]], [8.5, [12, 16, -592]], [9.2, [34, 37, -668]],
];
const SIZE = 9;
type Dive = Path & {flight: Flight; landAt: typeof landAt; weather(t: number): Billow; /** 飞行员往哪边看：左右、上下，弧度 */ glance(t: number): number; nod(t: number): number};
const createPath = (timeline: Timeline): Dive => {
  const pace = timeline.total / 9.2;
  const flight = createFlight({
    size: SIZE, route: ROUTE.map(([t, at]) => [t * pace, at]), ground: (x, z) => Math.max(0, landAt(x, z)),
    seats: ([[0, [0.5, 0.42, 2.1]], [1.9, [-0.2, 0.5, 1.75]], [3.4, [0, 0.46, 1.6]], [5.1, [0.25, 0.5, 1.7]], [6.2, [0.75, 0.3, 1.35]], [7.1, [1.3, 0.2, 0.35]], [8, [0.8, 0.3, 1.5]], [9.2, [0.2, 0.5, 2.6]]] as [number, V3][]).map(([t, from]) => [t * pace, from]),
  });
  return {
    timeline, flight, landAt, cameraAt: t => ({...flight.cameraAt(t), near: 0.6, far: 9000}),
    lightAt: () => ({...hourLight(15.6, 50), sunColor: [2.5, 1.98, 1.42], zenith: [0.085, 0.17, 0.36], horizon: [0.56, 0.6, 0.65], bounce: [0.4, 0.45, 0.52]}),   // 雪山的下午：太阳已经偏黄，影子还是蓝的
    subjectAt: t => flight.pose(t).at,
    glance: curve([0, 0.7, 1.3, 2.1, 5.8, 6.5, 7.2, 7.9, 9.2].map(s => s * pace), [0, -0.1, -0.75, 0, 0, 0.35, 1.15, 0.3, 0]),   // 先探头往下看一眼，掠水时扭头看镜头
    nod: curve([0, 0.7, 1.3, 2.1, 4.5, 5.6, 7.2, 9.2].map(s => s * pace), [0, 0, -0.3, 0, 0.15, 0, 0.08, 0]),
    weather: t => ({
      wind: [3, 0, 1.5], layer: {bottom: 236, top: 332, cover: 0.56, puff: 40, patchy: 0.6, shift: [60, 20], tint: [0.96, 1.03, 1.13], hole: {at: mix3(flight.pose(t + 0.1).at, flight.cameraAt(t).eye, 0.45), radius: 29}},
      plumes: FALLS.map(({foot}, i) => ({from: foot, since: -60, width: i ? 9 : 15, rise: i ? 8 : 12, spread: 0.7, tint: [0.86, 0.9, 0.94], fade: 5})),
    }),
  };
};

export const world: World<Dive> = {
  story: {
    title: '扎进峡湾', description: '红色水上飞机在云上翻身，贴着瀑布扎进峡湾，擦着水面飞出去。',
    beats: [{id: 'cruise', seconds: 2.5, label: '云上平飞，慢慢翻过身来'}, {id: 'dive', seconds: 3.1, label: '钻进云缝，贴着瀑布扎下去'}, {id: 'skim', seconds: 3.6, label: '改平，浮筒擦着水掠过帆船'}],
    words: {}, narration: [],
    sound: {   // 一台发动机从头响到尾，调子跟着飞机走：往下扎越转越高，擦水时落回来，加油门拉起时再冲上去
      spaces: [{from: ['cruise', 0], kind: 'field'}],
      layers: [
        {kind: 'engine', from: ['cruise', 0, -0.8], to: ['skim', 0.55], gain: [0.8, 1], pitch: [[['cruise', 0], 1], [['cruise', 0.95], 0.93], [['dive', 0.85], 1.5], [['skim', 0.18], 1.22], [['skim', 0.5], 1.08], [['skim', 0.72], 1.42], [['skim', 1], 1.16]]},
        {kind: 'engine', from: ['skim', 0.42], to: ['skim', 1, 1], gain: [1.6, 0.7], pitch: [[['skim', 0.5], 1.08], [['skim', 0.72], 1.42], [['skim', 1], 1.16]]},
        {kind: 'breeze', from: ['cruise', 0, -0.8], to: ['skim', 1, 1], gain: 0.16, follow: 0.9},
        {kind: 'rapids', from: ['dive', 0.3], to: ['skim', 0.1], gain: 0.2, pitch: [[['dive', 0], 0.6]]},
        {kind: 'rapids', from: ['skim', 0, 0.45], to: ['skim', 0, 2.6], gain: 0.2, pitch: [[['skim', 0], 1.3]]},
      ],
      hits: [{kind: 'breach', at: ['skim', 0, 0.8], gain: 0.8}, {kind: 'skip', at: ['skim', 0, 0.74], gain: 1.5}, {kind: 'skip', at: ['skim', 0, 1.18], gain: 0.8}, {kind: 'skip', at: ['skim', 0, 1.5], gain: 0.5}, {kind: 'skip', at: ['skim', 0, 1.9], gain: 0.9}],
      sprinkles: [], pads: [],
    },
  },
  air: {haze: 1 / 3200, veil: 0.8, disc: 0, stars: 0}, createPath,
  look: cinema<Dive>({
    grade: {...studio, bloomFrom: 1.5, bloom: 0.28, contrast: 1.12, vignette: 0.26, saturation: 1.02, shutter: 0.42, contact: 0.5}, air: {haze: 1 / 3200, veil: 0.8, disc: 0, stars: 0},
    extras: stage => ({
      volume: createBillow<Dive>(stage, (path, t) => path.weather(t)),
      follow: (path, t) => ({at: path.flight.pose(t).at, radius: 6.2}),
    }),
  }),

  build(stage) {
    const {three} = stage;
    const sky = createSky(three, stage.noise, stage.air);
    const parts: Solids[] = [];
    const put = (matter: Parameters<typeof createSolids>[1], ...spots: [at: V3, size?: V3, turn?: V3][]) => {
      const part = createSolids(stage, {...matter, count: Math.max(1, spots.length)});
      spots.forEach((spot, i) => part.place(i, ...spot));
      part.commit();
      parts.push(part);
      return part;
    };

    const {land, falls, pines} = createFjord(stage);
    parts.push(land, falls, pines);

    // 帆船：飞机从它们中间过去
    const swell = createSwell({height: 0.35, from: 200});
    const sea = createSea(stage, {swell, boats: 2, clouds: true, spray: true, deep: [0.003, 0.03, 0.042]});
    const shape = (w: number) => new three.Shape().moveTo(0, 0).lineTo(w, 0.2).quadraticCurveTo(w * 0.42, 4.6, 0, 9.4).lineTo(0, 0);
    const sail = (w: number) => new three.ShapeGeometry(shape(w), 24).rotateY(-Math.PI / 2);
    const yachts = ([[-34, -398, 0.5], [-58, -436, 1.1], [-30, -474, 0.2], [-72, -512, -0.6], [22, -560, 0.9], [-38, -590, 1.4], [58, -640, 0.3]] as const).map(([x, z, turn]) => {
      const group = new three.Group();
      group.position.set(x, 0, z);
      group.rotation.y = turn;
      const own = [
        put({geometry: new three.SphereGeometry(1, 40, 14, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).scale(1.5, 1.3, 5), thin: true, color: hex('#e8e6df'), roughness: 0.3, surface: 'albedo = mix(albedo, vec3(.03, .07, .16), step(vLocal.y, -.75));'}, [[0, 1.05, 0]]),
        put({geometry: new three.CylinderGeometry(1, 1, 0.12, 40).scale(1.44, 1, 4.85), color: hex('#9a6a3e'), roughness: 0.6}, [[0, 1, 0]]),
        put({geometry: new three.CylinderGeometry(0.06, 0.08, 11, 10), color: hex('#d8d2c4'), roughness: 0.5}, [[0, 6.4, -0.8]]),
        put({geometry: sail(4.4), thin: true, color: hex('#f2ede0'), through: [0.5, 0.46, 0.38], roughness: 0.9, surface: 'albedo *= 1. - .18*stripe(vLocal.y*.7, .06);'}, [[0, 2, -0.7]]),
        put({geometry: sail(-3.1), thin: true, color: hex('#d9552c'), through: [0.45, 0.13, 0.05], roughness: 0.9}, [[0, 1.7, -1.1], [1, 0.8, 1]]),
      ];
      for (const one of own) group.add(one.mesh);
      return {group, own};
    });

    const gulls = createGulls(stage, 26);
    const mist = put({geometry: new three.IcosahedronGeometry(1, 1), color: [0.9, 0.95, 1], roughness: 1, surface: 'glow = vec3(.3, .33, .36);'}, ...[...Array(420)].map((): [V3] => [[0, -99, 0]]));

    const plane = createPlane(stage);
    const shadow = createShadow(stage, [land, pines, falls, ...yachts.flatMap(one => one.own)], {center: [0, 110, -330], reach: 460, size: 3072, soft: 0.012});
    shadow.cover(land, pines, falls, sea, ...yachts.flatMap(one => one.own));
    const own = createShadow(stage, plane.solids, {center: [0, 0, 0], reach: 7.5, size: 1536, soft: 0.02});
    own.cover(...plane.solids);
    let scattered = false;

    return {
      objects: [shadow.mesh, own.mesh, sky.mesh, sea.mesh, land.mesh, falls.mesh, pines.mesh, ...gulls.meshes, mist.mesh, plane.group, ...yachts.map(one => one.group)],
      update(path, t) {
        const {at, turn} = path.flight.pose(t);
        if (!scattered) { scattered = true; path.flight.beside(420, 7, 34).forEach((spot, i) => { const s = 0.012 + 0.02 * ((i * 0.37) % 1); mist.place(i, spot[1] > 250 ? [0, -99, 0] : spot, [s, s, s]); }); mist.commit(); }
        plane.group.position.set(...at);
        plane.group.rotation.set(...turn);
        plane.update(t, [path.glance(t), path.nod(t)]);
        gulls.update(t);
        yachts.forEach(({group}, i) => { group.position.y = swell.heightAt(group.position.x, group.position.z, t, 6); group.rotation.z = 0.12 + 0.03 * Math.sin(t * 0.9 + i * 2); });
        const touch = (6.32 * path.timeline.total) / 9.2;
        const wet = clamp01((3.4 - at[1]) / 0.8);
        sea.update({weather: path.weather(t), boats: ([-1.35, 1.35]).map(side => ({track: s => { const p = path.flight.pose(Math.max(s, touch)); return [p.at[0] + p.right[0] * side - p.front[0] * 4.4, p.at[2] + p.right[2] * side - p.front[2] * 4.4]; }, length: 16, beam: 1.1 * wet, fade: 5, entry: 0.8, spray: 2}))}, t);
        own.refresh(at);
      },
      dispose() { for (const part of [...parts, sky, sea, shadow, own, plane, gulls]) part.dispose(); },
    };
  },
};
