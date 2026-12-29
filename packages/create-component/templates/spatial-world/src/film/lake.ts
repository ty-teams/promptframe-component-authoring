/**
 * 第三幕，望：丝带没有动，玻璃褪成了夜空，它们就是极光。下面是结冰的湖，冰上站着一个人。
 * 拍法是机位几乎不动，世界自己变：天一点点黑透，星星出来，光从左扫到右，冰面跟着亮。单位是米。
 */
import {studio} from '../stage/cinema';
import {createFloor} from '../stage/floor';
import {ease, hex, mix, mix3, type V3} from '../stage/maths';
import {createPage} from '../stage/page';
import type {Scene} from '../stage/scenes';
import {createSky} from '../stage/sky';
import {createShadow, createSolids} from '../stage/solids';
import {createText} from '../stage/text';
import {createRig, sunAt, type Timeline} from '../stage/timeline';
import type {CameraKey, Light, Path, Stage} from '../stage/types';
import {createWorkshop, skins} from '../stage/workshop';
import {createRibbons, HANGING} from './ribbons';

/** 上一幕的那处丝带，在这里挂在哪、多大 */
export const AURORA = {at: [0, 620, -2700] as V3, size: 420};
const GROW = AURORA.size / HANGING.size, WHO: V3 = [-1.5, 0, -11.5];

const camera: CameraKey[] = [
  {beat: 'arrive', at: 0, eye: [5, 34, -150], look: [0, 60, -260], fov: 50},
  {beat: 'watch', at: -0.05, eye: [1.6, 4.2, -19], look: [0, 20, -80], fov: 50},   // 从他头顶退过去，他才进画面
  {beat: 'watch', at: 0.3, eye: [0, 1.5, 0], look: [0, 13, -50], fov: 50, hold: 9, land: 1.1},
];
/** 天色：到的时候还剩一点暮色，看着看着就黑透了 */
const lightAt = (timeline: Timeline) => (t: number): Light => {
  const dark = ease(timeline.when('arrive', 0.2), timeline.when('watch', 0.7), t);
  return {
    sun: sunAt(24, 128), sunColor: mix3([0.26, 0.34, 0.5], [0.13, 0.2, 0.32], dark), zenith: mix3([0.022, 0.05, 0.13], [0.004, 0.008, 0.024], dark), horizon: mix3([0.2, 0.17, 0.25], [0.014, 0.034, 0.055], dark),
    glow: [0.02, 0.03, 0.05], fog: 0, air: {stars: ease(0.25, 1, dark)},
  };
};

/** 雪山：一圈起伏的地，离湖越远越高 */
function createRange({three}: Stage) {
  const [columns, rows] = [420, 90], geometry = new three.PlaneGeometry(1, 1, columns, rows), spots = geometry.getAttribute('position');
  const ridge = (x: number, y: number) => { let [sum, size, step] = [0, 0.5, 1]; for (let i = 0; i < 6; i += 1) { const n = Math.sin(x * step + 1.7 * Math.sin(y * step * 0.8 + i)) * Math.cos(y * step * 1.1 + 1.3 * Math.sin(x * step * 0.7 + i * 2)); sum += size * (1 - Math.abs(n)) ** 2; size *= 0.46; step *= 2.13; } return sum; };
  for (let i = 0; i < spots.count; i += 1) {
    const [u, v] = [spots.getX(i) + 0.5, spots.getY(i) + 0.5], a = mix(-1.75, 1.75, u), far = mix(1500, 6200, v ** 1.4), x = Math.sin(a) * far, z = -Math.cos(a) * far;
    const low = 0.55 + 0.45 * Math.min(1, (a / 0.7) ** 2);   // 正前方低一点，把天让出来
    spots.setXYZ(i, x, -40 + ease(0, 0.6, v) * low * (90 + 1000 * ridge(x * 0.0009, z * 0.0009) ** 2), z);
  }
  geometry.computeVertexNormals();
  return geometry;
}

function build(stage: Stage) {
  const {three} = stage, sky = createSky(three, stage.noise, stage.air), ribbons = createRibbons(stage), shine = {value: 0};
  ribbons.mesh.scale.setScalar(GROW);
  ribbons.mesh.position.set(...[0, 1, 2].map(i => AURORA.at[i]! - HANGING.at[i]! * GROW) as V3);
  const lake = createFloor(stage, {
    color: [0.012, 0.03, 0.045], wet: 0.95, rough: 0.12,
    surface: /* glsl */ `
      float snow = smoothstep(.52, .7, texture2D(uNoise, p*.0017 + .3).r*.45 + texture2D(uNoise, p*.011).r*.35 + mix(.5, texture2D(uNoise, p*.05).g, fadeDetail(p*.4))*.2);
      vec2 bend = p + (texture2D(uNoise, p*.02).rg - .5)*16.; float crack = 1.;
      for (int i = 0; i < 3; i++) { float s = i == 0 ? .021 : i == 1 ? .055 : .15; crack = min(crack, (abs(texture2D(uNoise, bend*s + float(i)*.31).r - .5) + .0015)/s*.55); }
      crack = (1. - smoothstep(.0, .09 + far*.004, crack))*exp(-far*.03);
      albedo = mix(albedo + vec3(.16, .3, .34)*crack, vec3(.62, .72, .82), snow*.85); wet *= 1. - .8*snow - .4*crack; rough += .5*snow + .1*grain.g;`,
  });
  const snow = createSolids(stage, {
    geometry: createRange(stage), color: [0.33, 0.4, 0.52], roughness: 0.9, uniforms: {uShine: shine}, declare: 'uniform float uShine;',
    surface: /* glsl */ `
      vec4 g = noiseOn(vWorld*.0021, n), f = noiseOn(vWorld*.009, n);
      n = bumped(n, vWorld*.0021, 34.);
      albedo = mix(albedo, vec3(.05, .06, .075), smoothstep(.78, .6, n.y + .3*(f.g - .5)));
      glow += albedo*mix(vec3(.02, .20, .10), vec3(.07, .06, .15), smoothstep(-2000., 2500., vWorld.x + 900.*g.r))*uShine*(.2 + .8*max(n.y, 0.));`,
  });
  // 冰上站着的人：大衣、围巾、毛线帽，背着手抬头看
  const shop = createWorkshop(stage, {size: 1.7}), coat = skins.cloth(hex('#3a2a26')), red = skins.cloth(hex('#d8342a'));
  shop.within({at: WHO, turn: [0, 0.25, 0]}, () => {
    for (const side of [-0.1, 0.1]) { shop.turned([[0.075, 0.05], [0.09, 0.7]], skins.cloth(hex('#1c2026')), {at: [side, 0, 0]}); shop.box([0.12, 0.1, 0.27], skins.plain(hex('#2a1c14')), {at: [side, 0.05, -0.04], round: 0.04}); }
    shop.turned([[0.29, 0.42], [0.25, 0.75], [0.2, 1.05], [0.23, 1.32], [0.17, 1.46], [0.07, 1.5]], coat);
    for (const side of [-1, 1]) shop.tube([[side * 0.22, 1.36, 0], [side * 0.31, 1.08, 0.04], [side * 0.27, 0.84, 0.02]], [0.075, 0.06], coat);
    shop.turned([[0.13, 0], [0.16, 0.05], [0.14, 0.12], [0.1, 0.13]], red, {at: [0, 1.44, 0]});
    shop.box([0.1, 0.42, 0.04], red, {at: [0.07, 1.24, 0.21], turn: [0.12, 0, 0.1], round: 0.02});
    shop.within({at: [0, 1.66, 0.02], turn: [0.35, 0, 0]}, () => { shop.add(new three.SphereGeometry(0.115, 32, 24), skins.plain(hex('#c98f6e'), 0.6), {}); shop.turned([[0.128, -0.01], [0.13, 0.05], [0.09, 0.13], [0, 0.155]], red); shop.add(new three.SphereGeometry(0.045, 20, 14), red, {at: [0, 0.17, 0]}); });
  });
  const who = shop.build({wear: 0, grime: 0, dust: 0.1}), shadow = createShadow(stage, [who], {center: [WHO[0], 1, WHO[2]], reach: 5, size: 1024});
  shadow.cover(lake, who);
  const page = createPage(three), note = page.add(createText(three, {text: stage.words.note ?? '', size: 34, weight: 500, color: [0.92, 0.95, 0.98]}), page.width * 0.066, page.height * 0.13);
  return {
    objects: [shadow.mesh, sky.mesh, lake.mesh, snow.mesh, who.mesh, ribbons.mesh, page.group], resize: lake.setSize,
    update({timeline, cameraAt}: Path, t: number) {
      const born = timeline.when('arrive', 0), full = ease(born, timeline.when('watch', 0.3), t), on = timeline.when('watch', 0.36);
      ribbons.uniforms.uAurora.value = 0.45 + 0.55 * ease(born - 0.4, born + 0.9, t);
      shine.value = 0.5 + 0.9 * full;
      shadow.refresh();
      note.show(ease(on, on + 0.8, t));
      page.follow(cameraAt(t));
    },
    dispose() { for (const part of [sky, lake, snow, who, ribbons, shadow, page]) part.dispose(); },
  };
}

export const lake: Scene = {
  beats: [{id: 'arrive', seconds: 1.6, label: '丝带成了极光，下面是结冰的湖'}, {id: 'watch', seconds: 4.4, label: '停下来看，天黑透，星星出来'}],
  words: {note: '从这里开始'},
  sound: {
    layers: [{kind: 'wind', from: ['arrive', 0], to: ['watch', 1], gain: 0.3}], hits: [{kind: 'chime', at: ['watch', 0.36], gain: 0.4}],
    sprinkles: [{kind: 'sparkle', from: ['watch', 0.1], to: ['watch', 0.9], perSecond: 3, gain: 0.25}],
    pads: [{from: ['arrive', 0], to: ['watch', 1], notes: [110, 164.8, 220, 277.2], gain: 0.6}], spaces: [{from: ['arrive', 0], kind: 'field'}],
  },
  grade: {...studio, bloom: 0.45, bloomFrom: 0.9, contrast: 1.12, saturation: 1.02, vignette: 0.3, tone: 0}, air: {haze: 1 / 16000, veil: 0, disc: 0, stars: 0},
  createPath: timeline => { const rig = createRig(timeline, camera); return {cameraAt: t => ({...rig(t), up: [0, 1, 0], near: 0.3, far: 12000}), lightAt: lightAt(timeline), subjectAt: () => WHO}; },
  build,
};
