/**
 * 第二幕，钻：弹珠里面。丝带绕着正中拧成一条通道，镜头从里面飞过去，气泡贴着镜头擦过，最后从两片丝带中间的缝里挤出去。
 * 拍法是穿行。前面的丝带自己慢慢立直、发起光来，下一幕它就是极光。
 */
import {AIR_GLSL} from '../stage/air';
import {studio} from '../stage/cinema';
import {ease, seededRandom, type V3} from '../stage/maths';
import type {Scene} from '../stage/scenes';
import {createSky} from '../stage/sky';
import {createSolids} from '../stage/solids';
import {createRig, sunAt} from '../stage/timeline';
import type {CameraKey, Light, Stage} from '../stage/types';
import {COLORS, createRibbons, HANGING} from './ribbons';

const camera: CameraKey[] = [
  {beat: 'glide', at: 0, eye: [0, 0, 24], look: [0, 0, 0], fov: 52, roll: 0},
  {beat: 'glide', at: 0.45, eye: [2.2, -1.2, 6], look: [-1.4, 1.4, -16], fov: 50, roll: -9},
  {beat: 'gap', at: 0, eye: [1.2, 1.6, -6], look: [-1, 1.5, -30], fov: 50, roll: -5},
  {beat: 'gap', at: 0.6, eye: [-3, 2, -34], look: [0, 6, -74], fov: 58, roll: 4},
  {beat: 'gap', at: 1, eye: [-2, 3, -46], look: [0, 9, -140], fov: 56, roll: 0},
];
const light: Light = {sun: sunAt(16, 14), sunColor: [2.5, 2, 1.3], zenith: [0.006, 0.05, 0.075], horizon: [0.018, 0.12, 0.15], glow: [0.85, 0.52, 0.22], fog: 0};

/** 远处：两层虚掉的丝带，和玻璃里细得像灰的气泡。一整块大布画完，跟着镜头挪，近的那层挪得多，远近就出来了 */
function createDistance({three, air, noise}: Stage) {
  const uniforms = {...air.uniforms, uNoise: {value: noise}, uTints: {value: COLORS.map(color => new three.Vector3(...color))}};
  const material = new three.ShaderMaterial({
    uniforms, side: three.BackSide, transparent: true, depthWrite: false, depthTest: false, blending: three.CustomBlending, blendSrc: three.OneFactor, blendDst: three.OneMinusSrcAlphaFactor,
    vertexShader: 'varying vec3 vRay; void main(){ vRay = position; gl_Position = projectionMatrix*viewMatrix*vec4(cameraPosition + position*50., 1.); }',
    fragmentShader: /* glsl */ `
      ${AIR_GLSL}
      uniform sampler2D uNoise; uniform vec3 uTints[3]; varying vec3 vRay;
      void main(){
        vec3 ray = normalize(vRay), sum = vec3(0.);
        for (int i = 0; i < 2; i++) {
          float layer = float(i), reach = i == 0 ? 60. : 130.;                       // 每层是套在外面的一圈筒，半径不同
          vec2 at = cameraPosition.xy/reach, way = ray.xy; float a = dot(way, way) + 1e-4, b = dot(at, way), far = (sqrt(max(b*b - a*(dot(at, at) - 1.), 0.)) - b)/a;
          vec2 hit = at + way*far; float along = cameraPosition.z/reach + ray.z*far, turn = atan(hit.y, hit.x);
          float wave = texture2D(uNoise, vec2(along*.05 + layer*.4, .3)).r, lane = turn*(1. + layer) + along*(1.5 - layer*.6) + wave*6. + layer*2. + uTime*.05, q = sin(lane);   // 绕一圈正好接上
          float body = smoothstep(.35, .8, q)*(1. - .55*smoothstep(.85, 1., q)), thread = .35 + 1.1*texture2D(uNoise, vec2(along*.015, q*.9 + layer*.3)).g;
          sum += (mix(uTints[i], uTints[i + 1], smoothstep(.4, 1., q))*.9 + .04)*body*thread*(i == 0 ? .34 : .2)*exp(-far*.22);
          float round_ = 40. + layer*36.; vec2 cell = vec2((turn/6.2832 + .5)*round_, along*(7. + layer*6.)), id = floor(cell); vec4 dice = texture2D(uNoise, (id*vec2(7., 13.) + .5)/256.);
          float d = length((fract(cell) - .18 - .64*dice.rg)*vec2(1., 1.2)), size = .025 + .14*dice.b*dice.b;
          sum += vec3(.45, .85, .9)*(smoothstep(size, size*.75, d) - .75*smoothstep(size*.8, size*.45, d))*smoothstep(.5, .62, dice.a)*.16*exp(-far*.25);   // 细气泡：只有一圈边
        }
        gl_FragColor = vec4(sum, 0.);
      }`,
  });
  const geometry = new three.SphereGeometry(1, 24, 16), mesh = new three.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  return {mesh, dispose() { geometry.dispose(); material.dispose(); }};
}

function build(stage: Stage) {
  const {three} = stage, random = seededRandom(stage.seed + 21), sky = createSky(three, stage.noise, stage.air), ribbons = createRibbons(stage);
  const far = createDistance(stage);
  // 气泡：中间几乎是空的，一圈亮边，一点高光
  const count = 260, bubbles = createSolids(stage, {
    geometry: new three.SphereGeometry(1, 32, 24), color: [0, 0, 0], count, roughness: 0.08,
    surface: /* glsl */ `
      vec3 eye = normalize(vWorld - cameraPosition); float rim = 1. - max(dot(-eye, n), 0.);
      if (rim < .52) discard;
      glow += (skyColor(reflect(eye, n)) + vec3(.35, .6, .6)*pow(rim, 3.))*(.4 + rim*rim);`,
  });
  const spots = Array.from({length: count}, (_, i) => { const a = random() * 6.283, away = 1.6 + random() * 13; return {at: [Math.cos(a) * away, Math.sin(a) * away, 24 - (i / count) * 130] as V3, size: 0.05 + 0.75 * random() ** 7, up: 0.3 + random() * 0.6}; });
  return {
    objects: [sky.mesh, far.mesh, bubbles.mesh, ribbons.mesh],
    update(path: {timeline: {when(id: string, u?: number): number}}, t: number) {
      spots.forEach(({at: [x, y, z], size, up}, i) => bubbles.place(i, [x + Math.sin(t * up + i) * 0.3, y + t * up, z], [size, size * 0.94, size]));
      bubbles.commit();
      ribbons.uniforms.uAurora.value = 0.45 * ease(path.timeline.when('gap', 0.35), path.timeline.when('gap', 1), t);
    },
    dispose() { for (const part of [sky, far, bubbles, ribbons]) part.dispose(); },
  };
}

export const inside: Scene = {
  beats: [{id: 'glide', seconds: 2, label: '弹珠里面，绕着丝带飞'}, {id: 'gap', seconds: 2.8, label: '从丝带的缝里挤过去'}],
  sound: {
    layers: [{kind: 'breeze', from: ['glide', 0, -0.4], to: ['gap', 1, 0.8], gain: 0.7, follow: 0.8}],
    hits: ([[0.1, 587, 0.16], [0.72, 868, 0.1], [0.93, 748, 0.07], [1.68, 1196, 0.06], [2.24, 571, 0.11]] as const).map(([at, note, gain]) => ({kind: 'glass', at: ['glide', at], note, gain})),   // 气泡擦过去，叮的一点。隔得有长有短，音高每次都偏一点，听着才不像排好的
    pads: [{from: ['glide', 0], to: ['gap', 1], notes: [146.8, 220], gain: 0.18}],
  },
  grade: {...studio, bloom: 0.35, bloomFrom: 1.2, contrast: 1.2, saturation: 1.12, vignette: 0.15}, air: {haze: 0.005, veil: 0, disc: 0, stars: 0},
  createPath: timeline => ({cameraAt: createRig(timeline, camera) as never, lightAt: () => light, subjectAt: () => HANGING.at}),
  build,
};
