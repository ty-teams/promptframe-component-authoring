/**
 * 材质目录：一张木桌上的静物，`stage/surfaces.ts` 里的八种材质各占一件，名字写在每件前面。
 * 顺便看三样光：影子离枝叶越远越软，东西贴桌的一圈暗带着木头的颜色，纸屏和叶子背光透亮。
 */
import type * as THREE from 'three';
import {cinema, studio} from '../stage/cinema';
import {hex, seededRandom, type V3} from '../stage/maths';
import {createSky} from '../stage/sky';
import {createShadow, createSolids} from '../stage/solids';
import {brushed, clay, frost, lacquer, paper, stone, velvet, wood} from '../stage/surfaces';
import {createText} from '../stage/text';
import {createRig, follow, sunAt} from '../stage/timeline';
import type {CameraKey, Light, World} from '../stage/types';

const camera: CameraKey[] = [
  {beat: 'near', at: 0, eye: [-1.25, 0.62, 2.1], look: [-0.62, 0.42, -0.1], fov: 34},
  {beat: 'near', at: 1, eye: [0.75, 0.6, 2.3], look: [0.45, 0.42, -0.1], fov: 34},
  {beat: 'all', at: 0.55, eye: [0.3, 1.5, 4.9], look: [0.1, 0.5, -0.1], fov: 34},
  {beat: 'all', at: 1, eye: [0.25, 1.5, 4.85], look: [0.1, 0.5, -0.1], fov: 34},
];
/** 主光从左后方斜着来：轮廓有亮边，薄的东西透光，影子朝镜头这边落 */
const light: Light = {sun: sunAt(37, -57), sunColor: [5.2, 4.3, 3.2], zenith: [0.06, 0.063, 0.075], horizon: [0.14, 0.115, 0.095], glow: [0.3, 0.2, 0.12], fog: 0};
const air = {haze: 0, veil: 0, disc: 0, stars: 0};

/** 名字印在桌子前沿，各在自己那件东西的下面 */
const NAMES: [string, number][] = [['wood', -1.55], ['clay', -0.95], ['frost', -0.5], ['lacquer', 0.04], ['paper', 0.46], ['stone', 0.87], ['brushed', 1.28], ['velvet', 1.76]];

export const world: World = {
  story: {
    title: '八种材质', description: '一张木桌上的静物，看材质、影子和透光。',
    beats: [{id: 'near', seconds: 4.5, label: '贴着桌面看过去'}, {id: 'all', seconds: 3.5, label: '退开看全'}],
    words: {}, narration: [],
    sound: {layers: [{kind: 'air', from: ['near', 0], to: ['all', 1], gain: 0.4}], hits: [], sprinkles: [], pads: [{from: ['near', 0], to: ['all', 1], notes: [147, 220, 294], gain: 0.4}]},
  },
  air,
  look: cinema({grade: {...studio, contrast: 1.08}, air}),
  createPath: timeline => ({timeline, lightAt: () => light, cameraAt: follow(timeline, createRig(timeline, camera), () => [0, 0, 0])}),

  build(stage) {
    const {three} = stage;
    const random = seededRandom(stage.seed);
    const lathe = (points: [number, number][]) => new three.LatheGeometry(new three.SplineCurve(points.map(p => new three.Vector2(...p))).getPoints(48), 96);
    /** 棱角磨圆的方块。真的东西没有锋利的边，这一线亮边最像实物 */
    const block = ([x, y, z]: V3, round: number) => {
      const geometry = new three.BoxGeometry(x, y, z, 24, 24, 24);
      const at = geometry.getAttribute('position') as THREE.BufferAttribute;
      const normal = geometry.getAttribute('normal') as THREE.BufferAttribute;
      const inner = new three.Vector3(x / 2 - round, y / 2 - round, z / 2 - round);
      const [p, core] = [new three.Vector3(), new three.Vector3()];
      for (let i = 0; i < at.count; i += 1) {
        p.fromBufferAttribute(at, i);
        core.copy(p).clamp(inner.clone().negate(), inner);
        p.sub(core).normalize();
        normal.setXYZ(i, p.x, p.y, p.z);
        core.addScaledVector(p, round);
        at.setXYZ(i, core.x, core.y, core.z);
      }
      return geometry;
    };

    const table = createSolids(stage, {geometry: block([5.6, 0.16, 3], 0.03), ...wood({color: hex('#5f3a24'), scale: 0.8})});
    table.place(0, [0, -0.08, 0]);
    const vase = createSolids(stage, {geometry: lathe([[0, 0], [0.2, 0], [0.33, 0.22], [0.3, 0.5], [0.12, 0.74], [0.11, 0.86], [0.15, 0.92], [0.1, 0.9], [0.08, 0.7]]), ...clay()});
    vase.place(0, [-1.5, 0, -0.15]);
    const bowl = createSolids(stage, {geometry: lathe([[0, 0], [0.16, 0], [0.17, 0.03], [0.3, 0.12], [0.37, 0.27], [0.355, 0.275], [0.28, 0.13], [0.14, 0.06], [0, 0.05]]), ...lacquer()});
    bowl.place(0, [-0.02, 0, 0.56]);
    const ice = createSolids(stage, {geometry: block([0.4, 0.4, 0.4], 0.05), ...frost()});
    ice.place(0, [-0.72, 0.2, 0.55], [1, 1, 1], [0, 0.5, 0]);
    const can = createSolids(stage, {geometry: lathe([[0, 0], [0.2, 0], [0.21, 0.02], [0.21, 0.02], [0.21, 0.6], [0.21, 0.6], [0.195, 0.62], [0, 0.62]]), ...brushed({along: 'y'})});
    can.place(0, [1.75, 0, -0.1]);
    const ball = createSolids(stage, {geometry: new three.SphereGeometry(0.3, 96, 64), ...velvet({scale: 1.6})});
    ball.place(0, [2.25, 0.29, 0.3]);

    const pebble = new three.SphereGeometry(0.3, 96, 64);
    const at = pebble.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < at.count; i += 1) {
      const [x, y, z] = [at.getX(i), at.getY(i), at.getZ(i)];
      const k = 1 + 0.07 * Math.sin(x * 9 + 1) * Math.cos(z * 8) + 0.05 * Math.sin(y * 13 + x * 7);
      at.setXYZ(i, x * k * 1.15, y * k * 0.72, z * k * 0.95);
    }
    pebble.computeVertexNormals();
    const rock = createSolids(stage, {geometry: pebble, ...stone({scale: 2})});
    rock.place(0, [1.05, 0.2, 0.52], [1, 1, 1], [0, 0.6, 0]);

    // 纸屏：一张弯着站住的纸，枝叶的影子从背后落上去
    const screen = createSolids(stage, {geometry: new three.CylinderGeometry(1.1, 1.1, 1.3, 96, 1, true, -0.62, 1.24), thin: true, ...paper()});
    screen.place(0, [0.33, 0.65, -1.47], [1, 1, 1], [0, 0.25, 0]);

    // 枝条从瓶口斜着伸过纸屏的背后，离桌面越来越远，看影子怎么散开
    const branch = new three.CatmullRomCurve3([[-1.5, 0.5, -0.15], [-1.47, 1.05, -0.2], [-1.15, 1.45, -0.5], [-0.55, 1.68, -0.8], [0.1, 1.66, -0.95]].map(p => new three.Vector3(...p)));
    const stem = createSolids(stage, {geometry: new three.TubeGeometry(branch, 60, 0.014, 8), ...clay({color: hex('#4a3524'), scale: 4})});
    stem.place(0, [0, 0, 0]);
    const blade = new three.PlaneGeometry(1, 1, 16, 8);
    const leaf = blade.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < leaf.count; i += 1) {
      const u = leaf.getX(i) + 0.5;
      const v = leaf.getY(i) * 0.62 * Math.sin(Math.PI * u ** 0.8) ** 0.8;
      leaf.setXYZ(i, u, v, Math.abs(v) * 0.35 - 0.22 * u * u);
    }
    blade.computeVertexNormals();
    const COUNT = 17;
    const leaves = createSolids(stage, {
      geometry: blade, count: COUNT, color: hex('#47702f'), roughness: 0.5, thin: true, through: hex('#6f9c2a'),
      surface: /* glsl */ `{
        float rib = 1. - smoothstep(.0, .02, abs(vLocal.y));                                    // 主脉不透光
        float vein = stripe(vLocal.x*9. - abs(vLocal.y)*7., .1)*fadeDetail(vLocal.x*9.);
        albedo *= (.8 + .4*vPick.x)*(1. + .5*rib);
        through *= (.75 + .4*vPick.y)*(1. - .6*rib)*(1. - .3*vein);
      }`,
    });
    for (let i = 0; i < COUNT; i += 1) {
      const p = branch.getPoint(0.3 + (0.7 * i) / (COUNT - 1));
      const size = 0.24 + random() * 0.12;
      leaves.place(i, [p.x, p.y, p.z], [size, size, size], [-0.9 + random() * 0.8, (i % 2 ? 0.9 : -0.9) + random() * 0.7, (random() - 0.5) * 1.2]);
    }

    const solids = [table, vase, bowl, ice, can, ball, rock, screen, stem, leaves];
    for (const one of solids) one.commit();
    const shadow = createShadow(stage, solids, {center: [0, 0.4, 0], reach: 3.2, size: 2048});
    shadow.cover(...solids);
    const sky = createSky(three, stage.noise, stage.air);
    const names = NAMES.map(([text, x]) => {
      const name = createText(three, {text, size: 64, weight: 500, color: hex('#d9c3a0'), align: 'center'});
      name.mesh.scale.setScalar(0.0013);
      name.mesh.position.set(x, -0.105, 1.503);
      return name;
    });
    return {
      objects: [shadow.mesh, sky.mesh, ...solids.map(one => one.mesh), ...names.map(name => name.mesh)],
      update() { shadow.refresh(); },
      dispose() { for (const part of [...solids, ...names, shadow, sky]) part.dispose(); },
    };
  },
};
