/**
 * 压成一线，再从线里打开：一屏吵闹的声浪压成一条亮线，那条线是天亮前的海平线。
 * 线落在画面多高，由新场景的海平线决定；线最细的时候，新世界从它上下两边打开。
 */
import {cinema, studio} from '../../stage/cinema';
import {createFloor} from '../../stage/floor';
import {ease, hex, mix3, softEase, type V3} from '../../stage/maths';
import {createCover, createPicture} from '../../stage/picture';
import {createSky} from '../../stage/sky';
import {createSolids} from '../../stage/solids';
import {createDaylight, sunAt, type Timeline} from '../../stage/timeline';
import type {AirSettings, CameraPose, Light, LightKey, Path, World} from '../../stage/types';
import {createWater} from '../../stage/water';

type LinePath = Path & {lightAt(t: number): Light; /** 旧画面还有多高，1 是占满 */ tallAt(t: number): number; /** 新世界从线里打开了多少 */ openAt(t: number): number; /** 声浪还有多响 */ loudAt(t: number): number};

const air: AirSettings = {haze: 0.004, veil: 0.8, disc: 1, stars: 0.5};
/** 线刚打开时天还黑着，打开的同时太阳露头 */
const dawn: LightKey[] = [
  {beat: 'squeeze', at: 0.6, sun: -1.5, sunColor: [0.5, 0.25, 0.14], zenith: [0.012, 0.025, 0.06], horizon: [0.2, 0.12, 0.1], glow: [0.6, 0.25, 0.1], fog: 0.004},
  {beat: 'open', at: 1, sun: 2.6, sunColor: [3.4, 1.6, 0.7], zenith: [0.02, 0.065, 0.17], horizon: [0.42, 0.2, 0.12], glow: [1.2, 0.42, 0.13], fog: 0.004},
];
const room: Light = {sun: sunAt(60, 180), sunColor: [0.1, 0.1, 0.12], zenith: [0.004, 0.005, 0.009], horizon: [0.012, 0.012, 0.02], glow: [0, 0, 0], fog: 0};
const roomPose = (t: number): CameraPose => ({eye: [-1.2 + t * 0.5, 1.9, 9.2], look: [-0.2 + t * 0.12, 1.75, 0], up: [0, 1, 0], fov: 38});

const createPath = (timeline: Timeline): LinePath => {
  const {when} = timeline;
  return {
    timeline,
    cameraAt: t => ({eye: [0, 1.15 + t * 0.03, 10 - t * 0.4], look: [0, 1.6 + t * 0.03, -10], up: [0, 1, 0], fov: 38}),
    lightAt: createDaylight(timeline, dawn, 7),
    tallAt: t => 1 - 0.997 * ease(when('squeeze', 0), when('squeeze', 0.92), t),
    openAt: t => ease(when('squeeze', 0.82), when('open', 0.95), t), // 线还没压到底，那边已经在开了,
    loudAt: t => 1 - 0.75 * softEase(when('noise', 0.7), when('squeeze', 0.7), t),
  };
};

export const world: World<LinePath> = {
  story: {
    title: '压成一线', description: '声浪压成一条线，线是海平线。',
    beats: [
      {id: 'noise', seconds: 1.1, label: '吵闹的声浪'},
      {id: 'squeeze', seconds: 1.1, label: '压成一条亮线'},
      {id: 'open', seconds: 1.2, label: '从线里打开，天亮'},
      {id: 'sea', seconds: 1, label: '安静的海'},
    ],
    words: {}, narration: [],
    sound: {layers: [{kind: 'hum', from: ['noise', 0], to: ['squeeze', 0.8], gain: 1}, {kind: 'waves', from: ['open', 0.1], to: ['sea', 1], gain: 0.7}], hits: [{kind: 'whoosh', at: ['squeeze', 0.55], gain: 0.7}, {kind: 'pluck', at: ['squeeze', 0.88], gain: 0.7, note: 660}], sprinkles: [], pads: []},
  },
  air, createPath,
  look: cinema({grade: {...studio, bloom: 0.1, contact: 0}, air}),

  build(stage) {
    const {three} = stage;
    // ------------------------------------------------------------ 旧场景：一排跟着声音跳的灯柱
    const old = createPicture(stage);
    const oldSky = createSky(three, stage.noise, old.stage.air);
    const table = createFloor(old.stage, {color: [0.02, 0.02, 0.025], wet: 1, rough: 0.25});
    const COUNT = 45;
    const colors = ['#ff2f6d', '#ff7a1f', '#ffd21f', '#1fd6a0', '#2f7bff'].map(hex);
    const bars = createSolids(old.stage, {
      geometry: new three.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), count: COUNT, color: [0.02, 0.02, 0.02], roughness: 0.4,
      pick: i => { const u = (i / (COUNT - 1)) * 3.999, k = Math.floor(u); return [...mix3(colors[k]!, colors[k + 1]!, u - k), i]; },
      surface: 'float y = vLocal.y*vSize.y; glow = vPick.rgb*(.35 + 1.5*vLocal.y*vLocal.y)*smoothstep(.0, .035, abs(fract(y/.16) - .5) - .06)*(abs(n.y) > .5 ? .6 : 1.);',
    });
    old.add(oldSky.mesh, table.mesh, bars.mesh);
    let spread = 1; // 竖屏窄，把一排柱子收拢，颜色才看得全
    const wave = (i: number, t: number) => {
      const beat = 0.62 + 0.38 * Math.exp(-((t * 2.4) % 1) * 3.2);
      const body = Math.exp(-(((i - COUNT / 2) / (COUNT * 0.36)) ** 2));
      return 0.18 + 2.9 * body * beat * Math.abs(Math.sin(i * 0.83 + t * 7.1) * 0.55 + Math.sin(i * 0.31 - t * 5.3) * 0.45);
    };

    // ------------------------------------------------------------ 新场景：天亮前的海，一条小船
    const sky = createSky(three, stage.noise, stage.air);
    const water = createWater(stage, {deep: hex('#0b2230'), shallow: hex('#1d5560'), shape: 'open = .45;'});
    const sail = (points: [number, number][]) => new three.ExtrudeGeometry(new three.Shape(points.map(([x, y]) => new three.Vector2(x, y))), {depth: 0.02, bevelEnabled: false});
    const boat = [
      createSolids(stage, {geometry: sail([[-0.95, 0.3], [-0.72, -0.08], [0.66, -0.08], [1.05, 0.36], [0.5, 0.27]]), color: [0.05, 0.035, 0.03], roughness: 0.7}),
      createSolids(stage, {geometry: sail([[-0.02, 0.42], [-0.02, 2.5], [-0.82, 0.46]]), color: [0.75, 0.66, 0.56], roughness: 0.9, surface: 'glow = uSunColor*.035;'}),
      createSolids(stage, {geometry: sail([[0.06, 0.42], [0.06, 2.15], [0.92, 0.42]]), color: [0.75, 0.66, 0.56], roughness: 0.9, surface: 'glow = uSunColor*.045;'}),
    ];

    // ------------------------------------------------------------ 旧画面怎么离开
    const uniforms = {uOld: {value: old.texture}, uTall: {value: 1}, uOpen: {value: 0}, uLine: {value: 0.5}};
    const cover = createCover(stage, {
      uniforms,
      declare: `uniform sampler2D uOld; uniform float uTall; uniform float uOpen; uniform float uLine;
        const float FOOT = .235;   // 旧画面朝哪一行压：柱子脚下`,
      glsl: /* glsl */ `
        float away = vUv.y - mix(uLine, FOOT, uTall);                                    // 一边压扁，一边移到海平线上
        float narrow = 1. - uTall, slim = smoothstep(.9, 1., narrow);
        float v = away/uTall + FOOT, soft = .001 + min(narrow, .22);                     // 上下边是虚的，看不出画面有框
        float inside = smoothstep(0., soft, v)*smoothstep(1., 1. - soft, v);
        // 越压越亮：光没有少，只是挤到一起了。压到最后，颜色混成一道暖白
        float bright = 1. + 2.2*narrow*narrow, along = exp(-pow((vUv.x - .5)*2.1, 2.));
        vec3 pressed = textureLod(uOld, vec2(vUv.x, clamp(v, .01, .99)), narrow*4.).rgb*bright;
        vec3 foot = mix(textureLod(uOld, vec2(vUv.x, FOOT + .02), 5.).rgb*bright, vec3(3.6, 2.1, 1.1), slim);
        float halo = exp(-abs(away)*260.)*3. + exp(-abs(away)*38.)*.32;                  // 线太细会断，用光晕接住
        vec3 light = pressed*inside*(1. - slim) + foot*halo*narrow*narrow*(.25 + along);
        // 打开：黑幕从线往上下两边退，线自己化进天边的亮光里
        float edge = uOpen*.95, veil = uOpen > 0. ? smoothstep(edge - .34*min(uOpen*3., 1.), edge + .02, abs(away)) : 1.;
        light *= 1. - smoothstep(0., .09, uOpen);
        color = vec4(vec3(.004, .005, .009)*veil + light, max(veil, clamp(max(light.r, max(light.g, light.b)), 0., 1.)));`,
    });
    const parts = [old, oldSky, table, bars, sky, water, ...boat, cover];

    return {
      objects: [old.mesh, sky.mesh, water.mesh, ...boat.map(one => one.mesh), cover.mesh],
      update(path, t) {
        const pose = path.cameraAt(t);
        const tall = path.tallAt(t);
        uniforms.uTall.value = tall;
        uniforms.uOpen.value = path.openAt(t);
        // 海平线在画面多高：镜头往上抬多少，它就落下去多少
        const away = Math.hypot(pose.look[0] - pose.eye[0], pose.look[2] - pose.eye[2]);
        uniforms.uLine.value = 0.5 - (pose.look[1] - pose.eye[1]) / away / Math.tan((pose.fov * Math.PI) / 360) / 2;
        cover.mesh.visible = path.openAt(t) < 1;
        if (path.openAt(t) < 0.75) {
          for (let i = 0; i < COUNT; i += 1) bars.place(i, [(i - (COUNT - 1) / 2) * 0.27 * spread, 0, 0], [0.17 * spread, Math.max(wave(i, t) * path.loudAt(t), 0.02), 0.17]);
          bars.commit();
          old.shoot(roomPose(t), room, t);
        }
        const at: V3 = [0.75 - t * 0.12, 0.02 + 0.03 * Math.sin(t * 1.6), -4];
        const tilt = 0.035 * Math.sin(t * 1.25);
        for (const part of boat) { part.place(0, at, [1, 1, 1], [0, 0.25, tilt]); part.commit(); }
      },
      resize(width, height) {
        old.resize(width, height);
        spread = Math.min(1, Math.max(0.42, (width / height) * 0.5625));
        table.setSize(width, height);
        water.setSize(width, height);
      },
      dispose() { for (const part of parts) part.dispose(); },
    };
  },
};
