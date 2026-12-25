/**
 * 趁看不清时换：街上的车灯虚成一片光斑，再对上焦，是河面上的灯。
 * 换掉的那一下正好最糊，两边又都是夜里的点点灯火，眼睛跟着光走，不会觉得断。
 */
import type * as THREE from 'three';
import {cinema, studio} from '../../stage/cinema';
import {createFloor} from '../../stage/floor';
import {ease, hex, seededRandom, softEase, type V3} from '../../stage/maths';
import {createCover, createPicture} from '../../stage/picture';
import {createSky} from '../../stage/sky';
import {createSolids} from '../../stage/solids';
import {pathFor, sunAt, type Timeline} from '../../stage/timeline';
import type {AirSettings, CameraPose, Light, Look, Path, World} from '../../stage/types';
import {createWater} from '../../stage/water';

type FocusPath = Path & {lightAt(t: number): Light; /** 虚成多大一个圆，占画面高度的几分之几 */ blurAt(t: number): number; /** 旧画面还剩多少 */ oldAt(t: number): number};

const street: Light = {sun: sunAt(50, 160), sunColor: [0.05, 0.06, 0.09], zenith: [0.006, 0.009, 0.018], horizon: [0.05, 0.045, 0.06], glow: [0, 0, 0], fog: 0.02};
const river: Light = {sun: sunAt(4, -14), sunColor: [0.35, 0.2, 0.16], zenith: [0.012, 0.022, 0.055], horizon: [0.075, 0.055, 0.075], glow: [0.3, 0.115, 0.055], fog: 0.012};
const air: AirSettings = {haze: 0.012, veil: 0.6, disc: 0, stars: 0.3};
const streetPose = (t: number): CameraPose => ({eye: [0.25, 1.35, 9 - t * 0.45], look: [0, 1.6, -6], up: [0, 1, 0], fov: 42});

const createPath = (timeline: Timeline): FocusPath => {
  const {when} = timeline;
  const middle = when('blur', 0.5);
  return {
    timeline,
    // 新场景的镜头从第一帧就在走，对上焦时它已经在动了
    cameraAt: t => ({eye: [0.45 - t * 0.08, 1.55 - t * 0.03, 10.6 - t * 0.6], look: [0, 1.05, -6], up: [0, 1, 0], fov: 42}),
    lightAt: () => river,
    blurAt: t => 0.052 * softEase(when('blur', 0), middle, t) * (1 - softEase(middle, when('blur', 1), t)),
    oldAt: t => 1 - ease(middle - 0.17, middle + 0.17, t),
  };
};

export const world: World<FocusPath> = {
  story: {
    title: '失焦换场', description: '车灯虚成光斑，对上焦是河灯。',
    beats: [
      {id: 'street', seconds: 1, label: '夜里的街'},
      {id: 'blur', seconds: 2, label: '失焦，再对上'},
      {id: 'river', seconds: 1.4, label: '河面上的灯'},
    ],
    words: {}, narration: [],
    sound: {layers: [{kind: 'rumble', from: ['street', 0], to: ['blur', 0.6], gain: 0.5}, {kind: 'stream', from: ['blur', 0.4], to: ['river', 1], gain: 0.4}], hits: [{kind: 'chime', at: ['blur', 0.75], gain: 0.5}], sprinkles: [], pads: []},
  },
  air, createPath,

  build(stage) {
    const {three} = stage;
    const random = seededRandom(stage.seed);
    // ------------------------------------------------------------ 旧场景：街
    const old = createPicture(stage, {haze: 0.014, veil: 0, disc: 0, stars: 0});
    const oldSky = createSky(three, stage.noise, old.stage.air);
    const road = createFloor(old.stage, {color: [0.03, 0.031, 0.035], wet: 0.85, rough: 0.6});
    const HOUSES = 16;
    const houses = createSolids(old.stage, {
      geometry: new three.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), count: HOUSES, color: [0.05, 0.05, 0.06], roughness: 0.8,
      surface: `vec3 q = vLocal*vSize; vec2 cell = vec2(q.x + q.z, q.y)/vec2(.62, .8), at = fract(cell);
        float pick = fract(sin(dot(floor(cell) + floor(vPick.xy*50.), vec2(12.9898, 78.233)))*43758.5453);
        glow = mix(vec3(1., .5, .18), vec3(.5, .7, 1.), step(.93, pick))*step(.66, pick)*(pick*3. - 1.8)*step(.22, at.x)*step(at.x, .78)*step(.25, at.y)*step(at.y, .72)*step(abs(n.y), .5);`,
    });
    for (let i = 0; i < HOUSES; i += 1) houses.place(i, [(i % 2 ? 1 : -1) * (5.4 + random()), 0, 3 - Math.floor(i / 2) * 4.2], [4, 4 + random() * 5, 3.9]);
    /** 灯：前 14 盏是路灯，后面是车灯，白的迎面来，红的往前去。vPick 前三个数是颜色，第四个是亮度 */
    const LAMPS = 14;
    const CARS = 12;
    const lights = createSolids(old.stage, {
      geometry: new three.SphereGeometry(1, 20, 12), count: LAMPS + CARS * 2, color: [0, 0, 0],
      pick: i => i < LAMPS ? [1, 0.62, 0.28, 9] : Math.floor((i - LAMPS) / 2) % 2 ? [1, 0.06, 0.03, 7] : [1, 0.86, 0.66, 12],
      surface: 'glow = vPick.rgb*vPick.w;',
    });
    const cars = createSolids(old.stage, {geometry: new three.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), count: CARS * 2, color: [0.03, 0.03, 0.036], roughness: 0.25, metal: 0.5});
    const poles = createSolids(old.stage, {geometry: new three.CylinderGeometry(0.03, 0.04, 3.4, 12).translate(0, 1.7, 0), count: LAMPS, color: [0.05, 0.05, 0.055], roughness: 0.5});
    for (let i = 0; i < LAMPS; i += 1) {
      const at: V3 = [(i % 2 ? 1 : -1) * 2.9, 0, 4 - Math.floor(i / 2) * 5];
      poles.place(i, at);
      lights.place(i, [at[0] * 0.94, 3.42, at[2]], [0.13, 0.07, 0.13]);
    }
    const starts = Array.from({length: CARS}, (_, i) => -34 + i * 3.6 + random() * 1.4);
    old.add(oldSky.mesh, road.mesh, houses.mesh, lights.mesh, cars.mesh, poles.mesh);

    // ------------------------------------------------------------ 新场景：河
    const sky = createSky(three, stage.noise, stage.air);
    const water = createWater(stage, {deep: hex('#0a1826'), shallow: hex('#173a44'), shape: 'open = 0.; sparkle = 0.; near *= .8;'});
    const hills = createSolids(stage, {geometry: new three.SphereGeometry(1, 64, 32), count: 5, color: [0.012, 0.016, 0.022], roughness: 1});
    ([[[-26, -3, -58], [26, 11, 10]], [[14, -3, -66], [34, 9, 10]], [[44, -3, -52], [22, 13, 10]], [[-62, -3, -50], [28, 15, 10]], [[-4, -3, -80], [30, 12, 8]]] as [V3, V3][]).forEach(([at, size], i) => hills.place(i, at, size));
    const COUNT = 30;
    const lanterns = createSolids(stage, {
      geometry: new three.CylinderGeometry(0.17, 0.125, 0.3, 28, 1).translate(0, 0.17, 0), count: COUNT, color: [0.5, 0.16, 0.05], roughness: 0.7,
      surface: `float up = vLocal.y/.32; float paper = .85 + .15*sin(atan(vLocal.z, vLocal.x)*14.);
        glow = mix(vec3(5.2, 1.9, .5), vec3(1.5, .3, .06), smoothstep(.1, 1., up))*paper*(.75 + .35*vPick.x)*(.94 + .06*sin(uTime*(7. + 5.*vPick.y) + vPick.z*40.));
        if (n.y > .5) glow = vec3(6., 2.8, .9)*exp(-dot(vLocal.xz, vLocal.xz)*50.);`,
    });
    // 头三盏离镜头近，是新场景的主角；其余越远越密
    const spots = Array.from({length: COUNT}, (_, i): V3 => i < 3 ? ([[0.12, 0, 4.1], [-0.72, 0, 2.6], [0.95, 0, 1.7]] as V3[])[i]! : [(random() - 0.5) * (3 + i * 0.55), 0, 1.6 - i * 0.72 - random()]);
    const cover = createCover(stage, {uniforms: {uOld: {value: old.texture}, uShow: {value: 1}}, declare: 'uniform sampler2D uOld; uniform float uShow;', glsl: 'color = vec4(texture2D(uOld, vUv).rgb, uShow);'});
    const show = (cover.mesh.material as THREE.ShaderMaterial).uniforms.uShow!;
    const parts = [old, oldSky, road, houses, lights, cars, poles, sky, water, hills, lanterns, cover];

    return {
      objects: [old.mesh, sky.mesh, water.mesh, hills.mesh, lanterns.mesh, cover.mesh],
      update(path, t) {
        show.value = path.oldAt(t);
        cover.mesh.visible = path.oldAt(t) > 0;
        if (cover.mesh.visible) {
          starts.forEach((start, i) => {
            const away = i % 2 === 1;
            const z = start + (away ? -1 : 1) * t * 3.4;
            const x = away ? 1.05 : -1.05;
            cars.place(i * 2, [x, 0.12, z], [1.3, 0.42, 2.7]);
            cars.place(i * 2 + 1, [x, 0.5, z], [1.05, 0.38, 1.4]);
            for (const side of [0, 1]) lights.place(LAMPS + i * 2 + side, [x + (side - 0.5) * 0.92, 0.4, z + 1.37], [0.1, 0.065, 0.03]);
          });
          cars.commit();
          lights.commit();
          old.shoot(streetPose(t), street, t);
        }
        spots.forEach(([x, , z], i) => {
          const sway = Math.sin(t * 1.3 + i * 2.1);
          lanterns.place(i, [x + t * 0.06, 0.015 * Math.sin(t * 1.7 + i), z + t * 0.05], [1, 1, 1], [0.05 * sway, i, 0.04 * Math.cos(t * 1.1 + i)]);
        });
        lanterns.commit();
      },
      resize(width, height) {
        old.resize(width, height);
        road.setSize(width, height);
        water.setSize(width, height);
      },
      dispose() { for (const part of parts) part.dispose(); },
    };
  },
  look: defocus(cinema({grade: {...studio, bloom: 0.12, contact: 0}, air}), (path, t) => path.blurAt(t)),
};

/**
 * 在别的成像前面加一道失焦，用在哪部片都行。亮的灯会变成一个个圆，所以换场前后画面里要有灯。
 * radius 是虚成多大的圆，占画面高度的几分之几，0 就是清楚的。
 */
export function defocus<P extends Path>(base: Look<P>, radius: (path: P, t: number) => number): Look<P> {
  return world => (host, initial) => {
    const {three} = host;
    const pass = base(world)(host, initial);
    const scene = new three.Scene();
    const flat = new three.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const uniforms = {uScene: {value: null as THREE.Texture | null}, uRadius: {value: 0}, uSize: {value: new three.Vector2()}};
    const material = new three.ShaderMaterial({
      uniforms, depthTest: false, depthWrite: false, toneMapped: false,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: /* glsl */ `
        uniform sampler2D uScene; uniform float uRadius; uniform vec2 uSize; varying vec2 vUv;
        void main(){
          float r = uRadius*uSize.y;                                         // 半径，像素
          if (r < .5) { gl_FragColor = textureLod(uScene, vUv, 0.); return; }
          float lod = max(log2(r*.2), 0.), turn = fract(52.9829189*fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))))*.6;
          vec3 sum = vec3(0.); float weight = 0.;
          for (int i = 0; i < 80; i++) {
            float u = (float(i) + .5)/80., a = float(i)*2.39996 + turn;
            vec3 c = min(textureLod(uScene, vUv + vec2(cos(a), sin(a))*sqrt(u)*r/uSize, lod).rgb, vec3(14.));
            float w = .8 + .35*u;                                            // 边上略亮，像真镜头的光斑
            sum += c*w; weight += w;
          }
          gl_FragColor = vec4(sum/weight, 1.);
        }`,
    });
    const quad = new three.Mesh(new three.PlaneGeometry(2, 2), material);
    quad.frustumCulled = false;
    scene.add(quad);
    const hdr = {type: three.HalfFloatType, depthBuffer: false};
    const sharp = new three.WebGLRenderTarget(4, 4, {...hdr, generateMipmaps: true, minFilter: three.LinearMipmapLinearFilter});
    const soft = new three.WebGLRenderTarget(4, 4, hdr);
    return {
      render(input) {
        const {renderer, color, width, height, clock} = input;
        const amount = radius(pathFor(world, clock.props.beats), clock.worldFrame / clock.fps);
        if (amount * height < 0.5) return pass.render(input);
        for (const target of [sharp, soft]) if (target.width !== width || target.height !== height) target.setSize(width, height);
        const draw = (from: THREE.Texture, r: number, to: THREE.WebGLRenderTarget) => {
          uniforms.uScene.value = from;
          uniforms.uRadius.value = r;
          uniforms.uSize.value.set(width, height);
          renderer.setRenderTarget(to);
          renderer.render(scene, flat);
        };
        draw(color, 0, sharp); // 先抄一份带缩小图的，取样才平滑
        draw(sharp.texture, amount, soft);
        return pass.render({...input, color: soft.texture});
      },
      dispose() {
        pass.dispose();
        sharp.dispose();
        soft.dispose();
        material.dispose();
        quad.geometry.dispose();
      },
    };
  };
}
