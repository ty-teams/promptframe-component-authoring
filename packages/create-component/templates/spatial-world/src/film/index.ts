/** 两个地方各写一套，镜头沿一条路走过去。最少要写哪些东西，看这一个文件和 story.ts 就够。 */
import {cinema, studio} from '../stage/cinema';
import {createFloor} from '../stage/floor';
import {ease, type V3} from '../stage/maths';
import {createPage} from '../stage/page';
import type {Road} from '../stage/road';
import {createSets} from '../stage/sets';
import {createSky} from '../stage/sky';
import {createShadow, createSolids} from '../stage/solids';
import {createText} from '../stage/text';
import type {Path, Stage, World} from '../stage/types';
import {createWorkshop, skins} from '../stage/workshop';
import {air, createRoute, HERO, LIGHTS, story, WINDOW} from './story';

/** 主角两边共用：和周围拉开材质。石头粗糙吃光，它光滑，接得住天光和高光 */
const createHero = (stage: Stage, [at, radius]: [V3, number]) => {
  const hero = createSolids(stage, {
    geometry: new stage.three.SphereGeometry(1, 96, 64), color: [0.62, 0.3, 0.16], metal: 1, roughness: 0.3,
    surface: /* glsl */ `
      vec4 g = noiseOn(vLocal*.25, n), f = noiseOn(vLocal*1.25, n);
      albedo *= .75 + .4*g.r;
      rough += .3*smoothstep(.5, .8, g.g) + .1*(f.b - .5);
      n = bumped(n, vLocal*.25, .006);`,
  });
  hero.place(0, at, [radius, radius, radius]);
  hero.commit();
  return hero;
};

/** 屋里：石墩、开着窗洞的墙。窗外不用做，走的就是外面那个地方 */
function createHall(stage: Stage) {
  const floor = createFloor(stage, {color: [0.07, 0.066, 0.062], wet: 0.45, rough: 0.5}), sky = createSky(stage.three, stage.noise, stage.air);
  const shop = createWorkshop(stage, {size: 4}), stone = skins.concrete(), {at: [x, y, z], wide, high} = WINDOW;
  const [left, right, low, top] = [x - wide / 2, x + wide / 2, y - high / 2, y + high / 2];
  shop.box([2, 0.72, 1.4], stone, {at: [-0.6, 0.36, 0], turn: [0, 0.2, 0], round: 0.03});
  shop.box([left + 7, 5, 0.4], stone, {at: [(left - 7) / 2, 2.5, z - 0.2]});       // 墙，四块围出一个洞
  shop.box([7 - right, 5, 0.4], stone, {at: [(right + 7) / 2, 2.5, z - 0.2]});
  shop.box([wide, low, 0.4], stone, {at: [x, low / 2, z - 0.2]});
  shop.box([wide, 5 - top, 0.4], stone, {at: [x, (top + 5) / 2, z - 0.2]});
  const walls = shop.build(), hero = createHero(stage, HERO.hall);
  const shadow = createShadow(stage, [walls, hero], {center: [0, 1, 0], reach: 9, size: 2048});
  shadow.cover(floor, walls, hero);
  return {
    objects: [shadow.mesh, sky.mesh, floor.mesh, walls.mesh, hero.mesh], resize: floor.setSize,
    update() { shadow.refresh(); },
    dispose() { for (const part of [sky, floor, walls, hero, shadow]) part.dispose(); },
  };
}

/** 外面：一片湿地，几块一层比一层远的石碑，中间是那颗球 */
function createField(stage: Stage) {
  const floor = createFloor(stage, {color: [0.1, 0.085, 0.065], wet: 0.4, rough: 0.35}), sky = createSky(stage.three, stage.noise, stage.air);
  const shop = createWorkshop(stage, {size: 30});
  for (const [at, size, turn] of [
    [[16, 9, -58], [5, 18, 3], 0.35], [[-36, 12, -92], [8, 24, 5], 0.5], [[30, 15, -140], [9, 30, 6], 0.4], [[-70, 22, -210], [14, 44, 9], 0.5], [[60, 26, -300], [16, 52, 10], 0.2],
  ] as [V3, V3, number][]) shop.box(size, skins.concrete(), {at, turn: [0, turn, 0], round: 0.1});
  const stones = shop.build(), hero = createHero(stage, HERO.field);
  const shadow = createShadow(stage, [stones, hero], {center: [0, 8, -80], reach: 90, size: 2048});
  shadow.cover(floor, stones, hero);
  return {
    objects: [shadow.mesh, sky.mesh, floor.mesh, stones.mesh, hero.mesh], resize: floor.setSize,
    update() { shadow.refresh(); },
    dispose() { for (const part of [sky, floor, stones, hero, shadow]) part.dispose(); },
  };
}

export const world: World<Path & {road: Road}> = {
  story, air,
  look: cinema({grade: studio, air}),
  createPath(timeline) {
    const road = createRoute(timeline);
    return {timeline, road, cameraAt: road.cameraAt, lightAt: t => LIGHTS[road.at(t).in]!, subjectAt: t => HERO[road.at(t).in as 'hall' | 'field'][0]};
  },

  build(stage) {
    const sets = createSets(stage, {hall: createHall, field: createField});
    const page = createPage(stage.three);
    const note = page.add(createText(stage.three, {text: stage.words.note ?? '', size: 34, weight: 500, color: [0.95, 0.92, 0.88]}), 84, 662);
    return {
      objects: [sets.group, page.group],
      update(path, t) {
        sets.show(path.road.at(t).in as 'hall' | 'field').update();   // 门里那一边也从这里要，所以每次都照 at(t) 摆
        const settled = path.timeline.when('field', 0.1);
        note.show(ease(settled, settled + 0.6, t));                    // 镜头落定了字才出来
        page.follow(path.cameraAt(t));
      },
      resize: sets.resize,
      dispose() { sets.dispose(); page.dispose(); },
    };
  },
};
