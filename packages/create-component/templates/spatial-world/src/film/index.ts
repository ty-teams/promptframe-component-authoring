/** 一个主角、几层远近、一盏主光。最少要写哪些东西，看这一个文件和 story.ts 就够。 */
import {cinema, studio} from '../stage/cinema';
import {createFloor} from '../stage/floor';
import {ease, type V3} from '../stage/maths';
import {createPage} from '../stage/page';
import {createSky} from '../stage/sky';
import {createShadow, createSolids} from '../stage/solids';
import {createText} from '../stage/text';
import {createDaylight, createRig, follow} from '../stage/timeline';
import type {Light, Path, World} from '../stage/types';
import {air, camera, HERO, light, story, SUN_AZIMUTH} from './story';

/** 石板：[位置, 大小, 朝向]。第一块是主角的底座，第二块在镜头跟前当遮挡，其余一层比一层远 */
const SLABS: [V3, V3, number][] = [
  [[0, 0.36, 0], [2.2, 0.72, 1.4], 0.2],
  [[-3.4, 2.4, 3.6], [0.9, 4.8, 0.5], 0.3],
  [[2.7, 3, -1.8], [1.4, 6, 1], 0.35],
  [[-1.9, 0.16, -4.4], [3.4, 0.32, 1.6], -0.1],
  [[-4.1, 3.4, -6], [1.8, 6.8, 1.1], 0.5],
  [[2.2, 3.4, -14], [2.4, 6.8, 1.6], 0.4],
  [[-6, 5, -24], [3.6, 10, 2.4], 0.5],
];

export const world: World<Path & {lightAt(t: number): Light}> = {
  story, air,
  look: cinema({grade: studio, air}),
  createPath: timeline => ({
    timeline,
    cameraAt: follow(timeline, createRig(timeline, camera), () => HERO),
    lightAt: createDaylight(timeline, light, SUN_AZIMUTH),
    subjectAt: () => HERO,
  }),

  build(stage) {
    const {three} = stage;
    const sky = createSky(three, stage.noise, stage.air);
    const floor = createFloor(stage, {color: [0.07, 0.066, 0.062], wet: 0.45, rough: 0.5});
    const slabs = createSolids(stage, {
      geometry: new three.BoxGeometry(1, 1, 1), count: SLABS.length, color: [0.2, 0.185, 0.17], roughness: 0.85,
      surface: /* glsl */ `
        vec3 p = vWorld*.16 + vPick.xyz*5.;                       // 每块错开，花纹不重复
        vec4 g = noiseOn(p, n), f = noiseOn(p*5., n);
        vec3 room = (.5 - abs(vLocal))*vSize;                     // 离棱角多远
        vec3 worn = smoothstep(.05 + .05*f.g, .0, room);
        n = normalize(n + sign(vLocal)*worn*.7);                  // 棱角磨圆，才接得住一线光
        n = bumped(n, p*4., .02);
        albedo *= (.55 + .6*g.r + .6*(f.b - .5))*(.85 + .3*vPick.w);
        rough -= .25*g.g;`,
    });
    SLABS.forEach(([at, size, turn], i) => slabs.place(i, at, size, [0, turn, 0]));
    // 主角：和周围拉开材质。石头粗糙吃光，它光滑，接得住天光和高光
    const hero = createSolids(stage, {
      geometry: new three.SphereGeometry(0.5, 96, 64), color: [0.62, 0.3, 0.16], metal: 1, roughness: 0.3,
      surface: /* glsl */ `
        vec4 g = noiseOn(vLocal*.5, n), f = noiseOn(vLocal*2.5, n);
        albedo *= .75 + .4*g.r;
        rough += .3*smoothstep(.5, .8, g.g) + .1*(f.b - .5);
        n = bumped(n, vLocal*.5, .006);`,
    });
    const shadow = createShadow(stage, [slabs, hero], {center: [0, 1, 0], reach: 9, size: 2048});
    shadow.cover(floor, slabs, hero);
    const page = createPage(three);
    const note = page.add(createText(three, {text: stage.words.note ?? '', size: 34, weight: 500, color: [0.95, 0.92, 0.88]}), 84, 662);
    const parts = [sky, floor, slabs, hero, shadow, page];

    return {
      objects: [shadow.mesh, sky.mesh, floor.mesh, slabs.mesh, hero.mesh, page.group],
      update(path, t) {
        hero.place(0, HERO);
        hero.commit();
        shadow.refresh();
        const settled = path.timeline.when('settle', 0.25);
        note.show(ease(settled, settled + 0.6, t));               // 镜头停稳了字才出来
        page.follow(path.cameraAt(t));
      },
      resize: floor.setSize,
      dispose() { for (const part of parts) part.dispose(); },
    };
  },
};
