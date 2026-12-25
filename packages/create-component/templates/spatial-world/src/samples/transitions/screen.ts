/**
 * 旧画面变成新场景里的一件东西：傍晚的风车，原来是夜里广场上一块亮着的屏。
 * 没有切换的那一刻。屏幕从头就在世界里，开头镜头正好站在它占满画面的位置，之后只是往后退。
 */
import {cinema, studio} from '../../stage/cinema';
import {createFloor} from '../../stage/floor';
import type {V3} from '../../stage/maths';
import {createPicture} from '../../stage/picture';
import {createSky} from '../../stage/sky';
import {createSolids} from '../../stage/solids';
import {createRig, follow, sunAt} from '../../stage/timeline';
import type {AirSettings, CameraKey, CameraPose, Light, World} from '../../stage/types';

/** 屏幕的高和中心。宽度跟着画面比例走，所以横屏竖屏开头都正好占满 */
const HEIGHT = 4;
const SCREEN: V3 = [0, 3.1, 0];
const FOV = 38;
const FULL = (HEIGHT / 2 / Math.tan((FOV * Math.PI) / 360)) * 0.995;

/** 机位相对屏幕中心写。头两行一样，是先让人看清旧画面 */
const camera: CameraKey[] = [
  {beat: 'field', at: 0, eye: [0, 0, FULL], look: [0, 0, 0], fov: FOV},
  {beat: 'field', at: 0.9, eye: [0, 0, FULL], look: [0, 0, 0], fov: FOV},
  {beat: 'plaza', at: 0, eye: [-2.5, -1.75, 11.2], look: [0.1, -0.75, 0], fov: FOV},
  {beat: 'plaza', at: 1, eye: [-3.1, -1.8, 12.6], look: [0.1, -0.8, 0], fov: FOV},
];
const night: Light = {sun: sunAt(38, 150), sunColor: [0.05, 0.065, 0.1], zenith: [0.006, 0.01, 0.022], horizon: [0.03, 0.045, 0.085], glow: [0, 0, 0], fog: 0.01};
const air: AirSettings = {haze: 0.012, veil: 0, disc: 0, stars: 0.25};

/** 旧场景自己的光和镜头。镜头一直在走，风车一直在转，缩成屏幕以后也不停 */
const dusk: Light = {sun: sunAt(9, 17), sunColor: [4.6, 2.5, 1.1], zenith: [0.035, 0.1, 0.2], horizon: [0.5, 0.25, 0.11], glow: [1.1, 0.45, 0.14], fog: 0.012};
const fieldPose = (t: number): CameraPose => ({eye: [-0.6 + t * 0.22, 1.5, 8], look: [-0.1 + t * 0.22, 2.35, 0], up: [0, 1, 0], fov: 40});
/** 风车：[脚下的位置, 大小, 转得多快, 起始角度]。第一架是主角 */
const MILLS: [V3, number, number, number][] = [
  [[0.35, 0, 0], 1, 1.5, 0.4], [[-3.4, 0.1, -5], 1, 1.3, 1.7], [[4.6, 0.2, -7], 1.05, 1.4, 0.9],
  [[-1.4, 0.3, -13], 1, 1.6, 2.6], [[-9, 0.4, -15], 1.1, 1.35, 0.2], [[8.5, 0.4, -20], 1.1, 1.5, 3.2], [[2.8, 0.5, -26], 1.1, 1.3, 1.2],
];
/** 看屏幕的人和远处的楼：[位置, 大小] */
const PEOPLE: [V3, number][] = [[[-1.25, 0, 3.1], 1], [[-0.75, 0, 3.3], 0.93], [[1.3, 0, 2.5], 1.04]];
const HOUSES: [V3, V3][] = [
  [[-9, 0, -9], [5, 9, 4]], [[-3.8, 0, -14], [4, 13, 4]], [[2.6, 0, -16], [5, 10, 4]], [[8, 0, -10], [4.4, 14, 4]], [[14, 0, -14], [5, 9, 5]], [[-16, 0, -15], [6, 12, 5]],
];

export const world: World = {
  story: {
    title: '画面变成屏幕', description: '旧画面落到新场景的一块屏上。',
    beats: [
      {id: 'field', seconds: 1.3, label: '傍晚的风车'},
      {id: 'pull', seconds: 1.9, label: '往后退，风车留在屏幕里'},
      {id: 'plaza', seconds: 1.3, label: '夜里的广场，风车还在转'},
    ],
    words: {}, narration: [],
    sound: {layers: [{kind: 'wind', from: ['field', 0], to: ['pull', 0.6], gain: 0.5}, {kind: 'hum', from: ['pull', 0.3], to: ['plaza', 1], gain: 0.6}], hits: [{kind: 'whoosh', at: ['pull', 0.35], gain: 0.5}], sprinkles: [], pads: []},
  },
  air,
  look: cinema({grade: {...studio, bloom: 0.1}, air}),
  createPath: timeline => ({timeline, cameraAt: follow(timeline, createRig(timeline, camera), () => SCREEN), lightAt: () => night, subjectAt: () => SCREEN}),

  build(stage) {
    const {three} = stage;
    // ------------------------------------------------------------ 旧场景，拍成一张画
    const old = createPicture(stage, {haze: 0.012, veil: 0.7, disc: 1, stars: 0});
    const oldSky = createSky(three, stage.noise, old.stage.air);
    const hill = createSolids(old.stage, {
      geometry: new three.SphereGeometry(1, 128, 64), color: [0.09, 0.11, 0.035], roughness: 0.95,
      surface: 'vec4 g = noiseOn(vWorld*.037, n), f = noiseOn(vWorld*.31, n); albedo *= .5 + .8*g.r + .3*(f.b - .5); n = bumped(n, vWorld*.31, .05);',
    });
    hill.place(0, [0, -30, -12], [70, 30.6, 40]);
    const towers = createSolids(old.stage, {geometry: new three.CylinderGeometry(0.035, 0.075, 3, 20).translate(0, 1.5, 0), count: MILLS.length, color: [0.75, 0.76, 0.78], roughness: 0.8});
    const blade = new three.BoxGeometry(0.13, 1.45, 0.03, 1, 6).translate(0, 0.75, 0);
    const corners = blade.getAttribute('position');
    for (let i = 0; i < corners.count; i += 1) corners.setX(i, corners.getX(i) * (1 - 0.55 * corners.getY(i)));
    const blades = createSolids(old.stage, {geometry: blade, count: MILLS.length * 3, color: [0.8, 0.81, 0.83], roughness: 0.8});
    MILLS.forEach(([at, size], i) => towers.place(i, at, [size, size, size]));
    old.add(oldSky.mesh, hill.mesh, towers.mesh, blades.mesh);

    // ------------------------------------------------------------ 新场景
    const uniforms = {uPicture: {value: old.texture}, uWide: {value: 1}};
    const screen = new three.Mesh(new three.PlaneGeometry(1, HEIGHT), new three.ShaderMaterial({
      uniforms, vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position, 1.); }',
      fragmentShader: 'uniform sampler2D uPicture; varying vec2 vUv; void main(){ gl_FragColor = vec4(texture2D(uPicture, vUv).rgb, 1.); }',
    }));
    screen.position.set(...SCREEN);
    /** 屏幕照出来的光：取整幅画的平均颜色，离屏幕越远越弱。旧画面变了，地上的光跟着变 */
    const spill = /* glsl */ `uniform sampler2D uPicture; uniform float uWide;
      vec3 spill(vec3 p){ vec3 d = vec3(max(abs(p.x) - uWide*.4, 0.), max(1.1 - p.y, 0.), p.z);
        return textureLod(uPicture, vec2(.5), 12.).rgb*step(0., p.z)*p.z/(1. + p.z)/(1. + dot(d, d)*.22); }`;
    const sky = createSky(three, stage.noise, stage.air);
    const floor = createFloor(stage, {color: [0.05, 0.052, 0.058], wet: 0.8, rough: 0.35, uniforms, declare: spill,
      surface: 'vec2 slab = abs(fract(p/1.2) - .5); albedo *= .45 + .55*smoothstep(.497, .488, max(slab.x, slab.y)); glow = spill(vWorld)*albedo*9.;'});
    const frame = createSolids(stage, {geometry: new three.BoxGeometry(1, 1, 1), count: 6, color: [0.02, 0.021, 0.024], roughness: 0.4, metal: 0.6});
    const people = createSolids(stage, {
      geometry: new three.LatheGeometry([[0, 0], [0.17, 0.01], [0.15, 0.5], [0.2, 1.1], [0.19, 1.28], [0.07, 1.4], [0.06, 1.44], [0.1, 1.5], [0.12, 1.59], [0.09, 1.69], [0, 1.72]].map(([x, y]) => new three.Vector2(x, y)), 28),
      count: PEOPLE.length, color: [0.05, 0.05, 0.06], roughness: 0.8, uniforms, declare: spill,
      surface: 'glow = spill(vWorld)*(max(-n.z, 0.)*.12 + pow(1. - abs(dot(n, normalize(cameraPosition - vWorld))), 3.)*.5);',
    });
    PEOPLE.forEach(([at, size], i) => people.place(i, at, [size, size, size]));
    const houses = createSolids(stage, {
      geometry: new three.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), count: HOUSES.length, color: [0.03, 0.034, 0.045], roughness: 0.9,
      surface: `vec3 q = vLocal*vSize; vec2 cell = vec2(q.x + q.z, q.y)/vec2(.42, .62), at = fract(cell);
        float pick = fract(sin(dot(floor(cell) + floor(vPick.xy*50.), vec2(12.9898, 78.233)))*43758.5453);
        glow = vec3(1., .55, .22)*.3*step(.84, pick)*(pick*6. - 4.7)*step(.2, at.x)*step(at.x, .8)*step(.25, at.y)*step(at.y, .75)*step(abs(n.y), .5);`,
    });
    HOUSES.forEach(([at, size], i) => houses.place(i, at, size));
    const parts = [old, oldSky, hill, towers, blades, sky, floor, frame, people, houses, screen.geometry, screen.material];

    return {
      objects: [old.mesh, screen, sky.mesh, floor.mesh, frame.mesh, people.mesh, houses.mesh],
      update(_path, t) {
        MILLS.forEach(([at, size, speed, turn], i) => {
          for (let k = 0; k < 3; k += 1) blades.place(i * 3 + k, [at[0], at[1] + 3 * size, at[2] + 0.09], [size, size, size], [0, 0, turn - t * speed + (k * Math.PI * 2) / 3]);
        });
        blades.commit();
        old.shoot(fieldPose(t), dusk, t);
      },
      resize(width, height) {
        const wide = (HEIGHT * width) / height;
        old.resize(width, height);
        floor.setSize(width, height);
        screen.scale.x = uniforms.uWide.value = wide;
        const [x, y] = SCREEN;
        const [side, top] = [wide / 2 + 0.06, HEIGHT / 2 + 0.06];
        frame.place(0, [x, y, -0.14], [wide, HEIGHT, 0.2]);
        frame.place(1, [x, y + top, -0.09], [wide + 0.24, 0.12, 0.3]);
        frame.place(2, [x, y - top, -0.09], [wide + 0.24, 0.12, 0.3]);
        frame.place(3, [x - side, y, -0.09], [0.12, HEIGHT + 0.24, 0.3]);
        frame.place(4, [x + side, y, -0.09], [0.12, HEIGHT + 0.24, 0.3]);
        frame.place(5, [x, 0.5, -0.12], [Math.min(wide * 0.5, 2.4), 1, 0.26]);
        frame.commit();
      },
      dispose() { for (const part of parts) part.dispose(); },
    };
  },
};
