/**
 * 从缝隙穿过，换了尺度：镜头钻进两本书的夹缝，两边的封面挡住一切，出来时站在峡谷里。
 *
 * 什么题目用它：从一件小东西讲到它里面的大世界：书和故事，零件和工厂，伤口和细胞。两头长得不像、缝也对不上的别用。
 * 没有换的那一下：两个场景在同一个世界里一前一后，镜头一口气走过去。光在最挤的时候换，观众看不见。
 * 亮点各管各的，只要其中一样就拿那一段：
 *   钻缝           camera：进缝前先对准，缝里只往前走不转头；GAP 是缝多宽，DEEP 是多深
 *   光悄悄换       blend 和 lightAt：在缝里从灯下变成太阳底下
 *   书和峡谷       build 里前后两段，各拿各的
 */
import {cinema, studio} from '../../stage/cinema';
import {createFloor} from '../../stage/floor';
import {hex, mix3, seededRandom, softEase, type V3} from '../../stage/maths';
import {createSky} from '../../stage/sky';
import {createShadow, createSolids} from '../../stage/solids';
import {createRig, follow, sunAt} from '../../stage/timeline';
import type {AirSettings, CameraKey, Light, World} from '../../stage/types';

/** 夹缝的中线、宽度，和书有多深。镜头必须沿中线走，不然会蹭进书里 */
const GAP = 0.32;
const DEEP = 1.9;
const camera: CameraKey[] = [
  {beat: 'shelf', at: 0, eye: [-1.5, 1.5, 6.4], look: [-0.35, 1.32, 0], fov: 36},
  {beat: 'shelf', at: 1, eye: [-0.55, 1.42, 4.3], look: [-0.05, 1.34, 0], fov: 36},
  {beat: 'gap', at: 0.35, eye: [0, 1.35, 1.6], look: [0, 1.35, -2], fov: 42},
  {beat: 'gap', at: 1, eye: [0, 1.35, -2.6], look: [0.05, 1.5, -8], fov: 50},
  {beat: 'canyon', at: 1, eye: [0.35, 1.75, -5.6], look: [0.6, 2.3, -14], fov: 50},
];
/** 台灯在镜头这边，太阳在峡谷那边 */
const lamp: Light = {sun: sunAt(36, -142), sunColor: [2.3, 1.4, 0.75], zenith: [0.014, 0.013, 0.014], horizon: [0.12, 0.085, 0.06], glow: [0, 0, 0], fog: 0.01};
const desert: Light = {sun: sunAt(30, 62), sunColor: [5.6, 3.5, 1.9], zenith: [0.045, 0.11, 0.24], horizon: [0.5, 0.31, 0.19], glow: [0.7, 0.4, 0.2], fog: 0.03};
const blend = (a: Light, b: Light, u: number): Light => ({
  sun: mix3(a.sun, b.sun, u), sunColor: mix3(a.sunColor, b.sunColor, u), zenith: mix3(a.zenith, b.zenith, u),
  horizon: mix3(a.horizon, b.horizon, u), glow: mix3(a.glow, b.glow, u), fog: a.fog + (b.fog - a.fog) * u,
});
const air: AirSettings = {haze: 0.02, veil: 0.7, disc: 0, stars: 0};
const CLOTH = ['#6b2a22', '#1f3d44', '#8f7040', '#33324a', '#4a5533', '#70402a', '#a89c80'].map(hex);
/** 岩柱：[位置, 大小]。近的两根接着书的位置，出缝时左右还是两堵墙 */
const ROCKS: [V3, V3][] = [
  [[-2.7, 0, -7], [1.9, 5.4, 2.1]], [[3.3, 0, -8.6], [2, 6.6, 2.2]], [[-4.4, 0, -13], [2.8, 8, 2.8]], [[1.2, 0, -19], [1.5, 6, 1.6]], [[6.6, 0, -17], [3.2, 9.5, 3]],
  [[-3, 0, -26], [3, 9.5, 3]], [[7, 0, -32], [4, 11, 4]], [[-12, 0, -24], [5, 12, 5]], [[-9, 0, -44], [6, 13, 5]], [[16, 0, -40], [6, 14, 6]],
];

export const world: World = {
  story: {
    title: '穿过夹缝', description: '从两本书的夹缝里钻过去，是一道峡谷。',
    beats: [
      {id: 'shelf', seconds: 1.3, label: '桌上的一排书'},
      {id: 'gap', seconds: 1.5, label: '钻进夹缝'},
      {id: 'canyon', seconds: 1.5, label: '峡谷'},
    ],
    words: {}, narration: [],
    sound: {layers: [{kind: 'wind', from: ['gap', 0.5], to: ['canyon', 1], gain: 0.9, follow: 0.6}], hits: [{kind: 'paper', at: ['shelf', 0.7], gain: 0.5}, {kind: 'whoosh', at: ['gap', 0.6], gain: 0.9}], sprinkles: [], pads: []},
  },
  air,
  look: cinema({grade: {...studio, shutter: 0.5}, air}),
  createPath: timeline => {
    const changing = [timeline.when('gap', 0.3), timeline.when('gap', 0.75)] as const;
    return {
      timeline, cameraAt: follow(timeline, createRig(timeline, camera), () => [0, 0, 0]),
      lightAt: t => blend(lamp, desert, softEase(...changing, t)),
    };
  },

  build(stage) {
    const {three} = stage;
    const random = seededRandom(stage.seed);
    const sky = createSky(three, stage.noise, stage.air);
    // ------------------------------------------------------------ 书：从夹缝往两边排
    const books: [V3, V3, V3][] = [];
    for (const side of [-1, 1]) {
      let x = GAP / 2;
      for (let i = 0; i < 15; i += 1) {
        const wide = 0.3 + random() * 0.36;
        const size: V3 = [wide, i === 0 ? 2.75 : 2.35 + random() * 0.45, DEEP - (i ? random() * 0.25 : 0)];
        books.push([[side * (x + wide / 2), size[1] / 2, -size[2] / 2 - (i ? random() * 0.1 : 0)], size, CLOTH[(i * 3 + (side > 0 ? 1 : 0)) % CLOTH.length]!]);
        x += wide;
      }
    }
    const shelf = createSolids(stage, {
      geometry: new three.BoxGeometry(1, 1, 1), count: books.length, color: [1, 1, 1], roughness: 0.75, pick: i => [...books[i]![2], random()],
      surface: /* glsl */ `
        vec3 q = vLocal*vSize; vec4 g = noiseOn(q*.5 + vPick.w*7., n), f = noiseOn(q*3.5, n);
        vec3 room = (.5 - abs(vLocal))*vSize;
        albedo = vPick.rgb*(.75 + .4*g.g + .25*(f.b - .5));
        n = bumped(n, q*3.5, .0025);
        float spine = step(.5, n.z), y = vLocal.y;
        float bands = step(abs(abs(y) - .36), .006) + step(abs(abs(y) - .33), .0025);             // 书脊上的烫金线和书名块
        float label = step(abs(y - .16), .085)*step(.05, room.x);
        float gold = spine*max(bands, label*step(.45, fract(y*vSize.y*11.))*step(.09 + .05*fract(floor(y*vSize.y*11.)*.37), room.x));
        albedo = mix(albedo, vec3(.78, .56, .25), gold); metal = gold; rough = mix(rough, .38, gold);
        n = normalize(n + vec3(sign(vLocal.x)*smoothstep(.09, 0., room.x)*.9, 0., 0.)*spine);       // 书脊是圆的
        float leaf = step(.5, n.y)*step(.03, room.x);                                              // 顶上看得到书页
        albedo = mix(albedo, vec3(.72, .64, .5)*(.8 + .3*sin(q.x*420.)), leaf);`,
    });
    books.forEach(([at, size], i) => shelf.place(i, at, size));
    const board = createSolids(stage, {
      geometry: new three.BoxGeometry(1, 1, 1), count: 2, color: [0.12, 0.06, 0.032], roughness: 0.6,
      surface: 'vec4 g = noiseOn(vWorld*vec3(.08, 1.1, .6), n); albedo *= .5 + g.r + .4*g.b; rough += .2*g.g;',
    });
    board.place(0, [0, 4.9, -0.9], [16, 3.9, 2.3]);
    board.place(1, [0, 2.7, -2], [16, 0.7, 0.08]); // 挡住书顶上露出来的峡谷，只让夹缝里透光

    // ------------------------------------------------------------ 峡谷：同一根岩柱，转个方向、换个大小
    const rock = new three.CylinderGeometry(0.42, 0.56, 1, 96, 120).translate(0, 0.5, 0);
    const points = rock.getAttribute('position');
    for (let i = 0; i < points.count; i += 1) {
      const [x, y, z] = [points.getX(i), points.getY(i), points.getZ(i)];
      const a = Math.atan2(z, x);
      const ledge = 0.05 * Math.sin(y * 23 + Math.sin(a * 2)) + 0.035 * Math.sin(y * 57 + 1.3 * Math.sin(a * 3 + 1));
      const wall = 1 + 0.16 * Math.sin(a * 3 + 0.7 + y) + 0.09 * Math.sin(a * 7 + y * 3) + 0.05 * Math.abs(Math.sin(a * 11 + y * 2)) + ledge;
      points.setXYZ(i, x * wall, y + (y > 0.99 ? 0.02 * Math.sin(a * 5) : 0), z * wall);
    }
    rock.computeVertexNormals();
    const rocks = createSolids(stage, {
      geometry: rock, count: ROCKS.length, color: [0.52, 0.2, 0.085], roughness: 0.95,
      surface: /* glsl */ `
        vec4 g = noiseOn(vWorld*.11, n), f = noiseOn(vWorld*.6, n);
        float layer = vWorld.y*1.5 + g.r*1.3 + vPick.x*3.;                                         // 一层一层的沉积
        albedo = mix(albedo, vec3(.68, .37, .19), smoothstep(.35, .65, .5 + .5*sin(layer*2.1))*.75);
        albedo *= .6 + .5*g.g + .5*(f.b - .4) - .14*smoothstep(.8, 1., sin(layer*7.));
        n = bumped(n, vWorld*.6, .06);`,
    });
    ROCKS.forEach(([at, size], i) => rocks.place(i, at, size, [0, i * 2.4, 0]));
    const floor = createFloor(stage, {
      color: [0.46, 0.21, 0.1], wet: 0, rough: 1,
      surface: /* glsl */ `
        float desk = step(${(-DEEP - 0.1).toFixed(2)}, p.y);                                      // 夹缝这头是桌面，那头是沙地
        vec4 wood = texture2D(uNoise, p*vec2(.05, .9)), sand = texture2D(uNoise, p*.12);
        albedo = mix(uColor*(.6 + .5*sand.r + .5*fine.b), vec3(.15, .075, .038)*(.55 + wood.r + .3*fine.b), desk);
        wet = .35*desk; rough = .8;`,
    });
    const shadow = createShadow(stage, [shelf, board, rocks], {center: [0.5, 1, -7], reach: 13, size: 2560, soft: 0.02});
    shadow.cover(shelf, board, rocks, floor);
    const parts = [sky, shelf, board, rocks, floor, shadow];

    return {
      objects: [shadow.mesh, sky.mesh, floor.mesh, shelf.mesh, board.mesh, rocks.mesh],
      update() {
        shadow.refresh();
      },
      resize: floor.setSize,
      dispose() { for (const part of parts) part.dispose(); },
    };
  },
};
