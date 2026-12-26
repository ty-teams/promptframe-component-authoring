/**
 * 一辆玩具车：现成的 .glb 模型怎么拍得好看。贴着车灯起，绕到侧面，一道门形灯管从车头扫到车尾，最后车灯亮起来。
 * 看之前把同目录的 toycar.glb 复制到 public/，来源和许可写在 README.md。
 *
 * 漆面和电镀好不好看，全看它照见了什么。空房间里它是一块死颜色，所以这里在车周围摆了一圈灯：
 * LAMPS 算出每个反光方向照见哪盏灯，车和台面用同一根灯管的位置，光扫过去时两边才对得上。
 */
import type * as THREE from 'three';
import {cinema, studio} from '../../stage/cinema';
import {createFloor} from '../../stage/floor';
import {ease, hex, softEase, type V3} from '../../stage/maths';
import {createModel} from '../../stage/model';
import {createShadow} from '../../stage/solids';
import {createSky} from '../../stage/sky';
import {createRig, follow, sunAt} from '../../stage/timeline';
import type {CameraKey, Light, World} from '../../stage/types';

const HERO: V3 = [0, 0.6, 0];
/** 车长 4，车头朝 +z。都是相对车身中间写的 */
const camera: CameraKey[] = [
  {beat: 'near', at: 0, eye: [1.3, 0.02, 3.35], look: [0.68, 0.0, 1.7], fov: 24},
  {beat: 'near', at: 1, eye: [2.35, 0.1, 3.0], look: [0.52, -0.02, 1.3], fov: 27},
  {beat: 'side', at: 0.55, eye: [5.5, 0.35, 0.8], look: [0, 0.02, 0.05], fov: 30},
  {beat: 'whole', at: 0.4, eye: [3.6, 0.6, 4.9], look: [0.1, 0.02, 0.2], fov: 27},
  {beat: 'whole', at: 1, eye: [3.3, 0.55, 5.0], look: [0.1, 0.02, 0.2], fov: 27},
];
const light: Light = {sun: sunAt(48, -150), sunColor: [1.5, 1.35, 1.2], zenith: [0.016, 0.018, 0.026], horizon: [0.05, 0.05, 0.062], glow: [0.12, 0.09, 0.06], fog: 0};
const air = {haze: 0.012, veil: 0, disc: 0, stars: 0};

/** 一间看不见的灯房：顶高 4.2，左右墙在 6，前墙在 8。沿车身有两条长柔光箱，前面立着一块，门形灯管会走 */
const LAMPS = /* glsl */ `
  uniform vec2 uTube;   // 灯管走到哪（z），有多亮
  float bar(float x, float half_, float soft){ return smoothstep(half_ + soft, half_ - soft, abs(x)); }
  /** 从 p 朝 r 看过去，看到多亮的灯。soft 是表面多糊 */
  float lamps(vec3 p, vec3 r, float soft){
    vec3 far = (vec3(6., 4.2, 8.) - p*sign(r))/max(abs(r), vec3(1e-4));
    if (r.y < 0.) far.y = 1e5;
    vec3 q = p + r*min(far.x, min(far.y, far.z));
    if (q.y < 0.) return 0.;
    float front = step(far.z, min(far.x, far.y)), wall = (1. - front)*step(far.x, far.y);
    float top = (1. - front - wall)*(.35 + 1.1*bar(q.x + 1.4, .6, .15 + soft))*bar(q.z, 4.2, 1.5 + soft);
    float side = wall*(1.3*smoothstep(.2, 4.2, q.y) + 1.2*bar(q.y - 2.7, .3, .1 + soft*1.5))*bar(q.z, 5., 2.5 + soft);
    float card = front*bar(q.x - 3.2, 1.3, .3 + soft)*bar(q.y - 2., 1.3, .3 + soft)*step(0., r.z);
    float tube = (1. - front)*bar(q.z - uTube.x, .17, .06 + soft)*smoothstep(.2, .8, q.y);
    return top + side + card*1.2 + tube*uTube.y*8./(1. + soft*4.);
  }
  /** 灯管照到不反光的地方，有多亮 */
  float spill(vec3 p){ float d = p.z - uTube.x; return uTube.y/(1. + d*d*1.6); }
`;

export const world: World = {
  story: {
    title: '玩具车', description: '一道灯管从车头扫到车尾，看模型的漆面、电镀和影子。',
    beats: [{id: 'near', seconds: 3, label: '贴着车灯'}, {id: 'side', seconds: 3.6, label: '绕到侧面，灯管扫过去'}, {id: 'whole', seconds: 3.6, label: '退开看全，车灯亮起'}],
    words: {}, narration: [],
    sound: {
      layers: [{kind: 'hum', from: ['near', 0], to: ['whole', 1], gain: 0.25}],
      hits: [{kind: 'whoosh', at: ['side', 0.2], gain: 0.35}, {kind: 'click', at: ['whole', 0.42], gain: 0.6}],
      sprinkles: [], pads: [{from: ['near', 0], to: ['whole', 1], notes: [98, 147, 220], gain: 0.45}],
    },
  },
  models: ['toycar.glb'],
  air,
  look: cinema({grade: {...studio, bloom: 0.35, bloomFrom: 1.5, contrast: 1.06}, air, extras: () => ({focus: (path, t) => {
    const {eye, look} = path.cameraAt(t);
    const back = ease(path.timeline.when('near', 0.6), path.timeline.when('side', 0.5), t);
    return {distance: Math.hypot(eye[0] - look[0], eye[1] - look[1], eye[2] - look[2]) - 0.15 - back * 0.7, blur: 0.55 - back * 0.4};
  }})}),
  createPath: timeline => ({timeline, lightAt: () => light, subjectAt: () => HERO, cameraAt: follow(timeline, createRig(timeline, camera), () => HERO)}),

  build(stage) {
    const tube = {value: new stage.three.Vector2()};
    const head = {value: 0};
    const car = createModel(stage, {
      model: stage.models.toycar, length: 4,
      declare: LAMPS, uniforms: {uTube: tube},
      surface: /* glsl */ `{
        vec3 view = normalize(cameraPosition - vWorld);
        float edge = pow(1. - max(dot(n, view), 0.), 5.);
        vec3 mirror = mix(vec3(.045), albedo, metal);
        glow += (mirror + (1. - mirror)*edge)*lamps(vWorld, reflect(-view, n), rough*rough*2.)*open;
        glow += albedo*(1. - metal)*spill(vWorld)*max(dot(n, normalize(vec3(.5, 1., 0.)))*.7 + .3, 0.)*.45*open;
      }`,
    });
    const bulbs = car.parts.filter(part => part.uniforms.uLights); // 带发光贴图的那块网格，车灯画在它上面
    const floor = createFloor(stage, {
      color: hex('#232428'), wet: 0.75, rough: 0.35, declare: `${LAMPS} uniform float uHead;`, uniforms: {uTube: tube, uHead: head},
      surface: /* glsl */ `
        glow += albedo*spill(vWorld)*1.1*exp(-dot(p, p)*.03);
        vec2 beam = vec2(abs(p.x) - .66, max(p.y - 1.75, 0.));     // 两束车灯落在台面上，越远越散
        glow += albedo*vec3(1., .93, .8)*uHead*9.*smoothstep(0., .5, beam.y)*exp(-beam.y*.55)*exp(-beam.x*beam.x/pow(.22 + .28*beam.y, 2.));`,
    });
    const sky = createSky(stage.three, stage.noise, stage.air);
    const shadow = createShadow(stage, car.parts, {center: [0, 0.6, 0], reach: 3.4, size: 2048, soft: 0.1});
    shadow.cover(floor, ...car.parts);
    return {
      objects: [shadow.mesh, sky.mesh, floor.mesh, car.group],
      update(path, t) {
        const {when} = path.timeline;
        const on = when('whole', 0.42);
        tube.value.set(4 - softEase(when('near', 0.25), when('whole', 0.1), t) * 8.5, ease(when('near', 0.15), when('near', 0.5), t) * (1 - ease(when('side', 0.9), on, t) * 0.8));
        // 灯丝先闪一下再站稳，才像接上了电
        head.value = ease(on, on + 0.05, t) * (1 - 0.7 * ease(on + 0.07, on + 0.12, t) + 0.7 * ease(on + 0.16, on + 0.5, t));
        for (const {uniforms} of bulbs) (uniforms.uEmit!.value as THREE.Color).setRGB(1, 0.93, 0.8).multiplyScalar(head.value * 3.2);
        shadow.refresh();
      },
      resize: floor.setSize,
      dispose() { for (const part of [car, floor, sky, shadow]) part.dispose(); },
    };
  },
};
