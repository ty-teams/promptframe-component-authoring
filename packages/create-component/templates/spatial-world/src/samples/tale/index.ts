/** 《从前有座山》 */
import type * as THREE from 'three';
import {cinema, mixGrade, studio} from '../../stage/cinema';
import {add, clamp01, ease, mix, mix3, softEase, type V3} from '../../stage/maths';
import {createSky} from '../../stage/sky';
import {createShadow, createSolids, type Solids} from '../../stage/solids';
import {createText} from '../../stage/text';
import type {Grade, Stage, World} from '../../stage/types';
import {createCity, TOWER} from './city';
import {createCursor} from './cursor';
import {createHills} from './hills';
import {createMist} from './mist';
import {createLine, createPaper, INK} from './page';
import {CITY_LEAF, createPath, HILL_EYE, HILL_LEAF, SPACE_EYE, STAR_LEAF, TEMPLE, type Leaf, type TalePath} from './path';
import {createSpace, createStar, DESK} from './star';
import {story} from './story';
import {createTemple} from './temple';
import {createTower} from './tower';

const flat: Grade = {
  ...studio,
  exposure: 1,
  bloom: 0,
  bloomFrom: 1.4,
  vignette: 0.05,
  contact: 0,
  shutter: 0.5,
  contrast: 1,
  tone: 0,
  grain: 0.012,
  saturation: 1,
  rays: 0,
  shadows: [1, 1, 1],
  highlights: [1, 1, 1],
};
const scroll: Grade = {
  ...flat,
  exposure: 1.02,
  bloom: 0.22,
  bloomFrom: 1.5,
  contact: 0.75,
  vignette: 0.12,
  contrast: 1.12,
  saturation: 1.14,
  rays: 0.25,
  shadows: [0.93, 0.99, 1.07],
  highlights: [1.03, 1, 0.94],
};
const candle: Grade = {...scroll, exposure: 1.12, bloom: 0.5, bloomFrom: 1.1, contrast: 1.16, vignette: 0.17, shadows: [0.92, 0.97, 1.12], highlights: [1.05, 1, 0.92]};

const cosmos: Grade = {
  ...scroll,
  exposure: 1.3,
  bloom: 0.6,
  bloomFrom: 1.0,
  contrast: 1.12,
  vignette: 0.16,
  saturation: 1.1,
  contact: 0.7,
  rays: 0,
  shadows: [0.92, 0.96, 1.16],
  highlights: [1.05, 1, 0.94],
};
const neon: Grade = {
  ...scroll,
  exposure: 1.35,
  bloom: 0.62,
  bloomFrom: 0.95,
  contrast: 1.14,
  vignette: 0.16,
  saturation: 1.08,
  contact: 0.7,
  rays: 0,
  shadows: [0.88, 0.98, 1.16],
  highlights: [1.05, 1, 0.94],
};

/** 一个世界：装在一个会缩放的 Group 里，自己管自己的影子 */
type Scene = {
  group: THREE.Group;
  front?: THREE.Group;
  /** 自己的天空，不跟着世界缩放 */ sky?: THREE.Mesh;
  /** c 是这个世界自己的时间，倒带时往回走；t 是片子的时间 */ update(path: TalePath, c: number, t: number, height: number): void;
  dispose(): void;
};

/** 世界开头那张铺在地上的大纸 */
function ground(stage: Stage, slots: string[][]) {
  const page = new stage.three.Group();
  page.rotation.x = -Math.PI / 2;
  const paper = createPaper(stage, 1400, 1400);
  const line = createLine(stage, slots);
  page.add(paper.solid.mesh, ...line.solids.map(one => one.mesh));
  return {
    page,
    paper,
    line,
    solids: [paper.solid, ...line.solids],
    lit(u: number) {
      paper.lit.value = line.lit.value = u;
    },
  };
}
/** 世界深处那张小纸，和下一个世界开头的大纸一模一样 */
function leaf(stage: Stage, where: Leaf, text: string, warm: V3) {
  const page = new stage.three.Group();
  page.position.set(...where.at);
  page.rotation.x = (-where.el * Math.PI) / 180;
  page.scale.setScalar(where.size);
  const paper = createPaper(stage, 14, 9, 0.25, warm);
  const line = createLine(
    stage,
    [...text].map(char => [char]),
  );
  line.set([...text]);
  page.add(paper.solid.mesh, ...line.solids.map(one => one.mesh));
  return {
    page,
    paper,
    line,
    solids: [paper.solid, ...line.solids],
    lit(u: number) {
      paper.lit.value = line.lit.value = u;
    },
  };
}

function mountains(stage: Stage): Scene {
  const group = new stage.three.Group();
  const start = ground(stage, [['从'], ['前'], ['有'], ['座'], ['山']]);
  const book = leaf(stage, HILL_LEAF, '从前有座山', [0.85, 0.62, 0.36]);
  const hills = createHills(stage, {spine: [...HILL_EYE, TEMPLE], temple: TEMPLE, hero: [2, 0, 0]});
  const temple = createTemple(stage, t => 0.9 + 0.07 * Math.sin(t * 11) + 0.06 * Math.sin(t * 17.3 + 1));
  const hall = new stage.three.Group();
  hall.position.set(...TEMPLE);
  hall.add(...temple.solids.map(one => one.mesh));
  const solids: Solids[] = [...hills.solids, ...temple.solids, ...start.solids, ...book.solids];
  const shadow = createShadow(stage, [...hills.solids, ...temple.solids.slice(0, -1), book.paper.solid], {center: [0, 0, 0], reach: 2.2, size: 3072});
  shadow.cover(...solids);
  group.add(shadow.mesh, start.page, book.page, hall, ...hills.solids.map(one => one.mesh));
  return {
    group,
    update(path, t) {
      const {when} = path.timeline;
      start.lit(path.litAt(t));
      book.lit(path.litAt(t));
      const up = clamp01((t - when('open', 0.55)) / 2.6);
      hall.visible = book.page.visible = up > 0.6;
      const sink = 14 * (1 - ease(0.6, 1, up));
      hall.position.set(...add(TEMPLE, [0, -sink, 0]));
      book.page.position.set(...add(HILL_LEAF.at, [0, -sink, 0]));
      const stand = softEase(when('open', 0.4), when('open', 0.66), t);
      const size = mix(1, 9, softEase(when('open', 0.44), when('open', 0.92), t));
      start.line.set(['从', '前', '有', t > 0.75 ? '座' : '', t > 1.15 && t < when('open', 0.4) ? '山' : '']);
      const at = mix3([2, 0, 0], [2, 0, -4], stand);
      at[1] = mix(0.01, size * 0.42, stand);
      hills.update(up, ease(when('open', 0.5), when('open', 0.85), t), {at, size, tilt: stand});
      hills.hero.mesh.visible = t >= when('open', 0.4);
      temple.update(t, path.talkAt(t), path.duskAt(t));
      shadow.refresh();
    },
    dispose() {
      shadow.dispose();
      for (const one of solids) one.dispose();
    },
  };
}

function town(stage: Stage): Scene {
  const group = new stage.three.Group();
  const start = ground(stage, [['从'], ['前'], ['有'], ['座'], ['山', '城']]);
  start.page.position.y = 0.012; // 压在路面上面，墨色漫过来以后就收起来
  const screen = leaf(stage, CITY_LEAF, '从前有座城', [0.95, 1.0, 1.12]);
  const city = createCity(stage);
  const tower = createTower(stage, TOWER[1]);
  const deck = new stage.three.Group();
  deck.add(...tower.solids.map(one => one.mesh));
  const moon = createSolids(stage, {
    geometry: new stage.three.SphereGeometry(1, 64, 48),
    color: [1, 1, 1],
    surface:
      'vec4 g = homeNoise(.028), f = homeNoise(.11); albedo = vec3(0.); metal = 1.; rough = 1.; glow = vec3(1.5, 1.28, .92)*(.55 + .75*smoothstep(.3, .62, g.r) + .2*(f.g - .5))*.9;',
  });
  moon.place(0, [44, 92, -300], [26, 26, 26]);
  const solids: Solids[] = [...city.solids, ...tower.solids, moon, ...start.solids, ...screen.solids];
  const shadow = createShadow(stage, [...city.casters, ...tower.casters], {center: [0, 0, 0], reach: 2.4, size: 3072});
  shadow.cover(...solids);
  group.add(shadow.mesh, start.page, screen.page, deck, moon.mesh, ...city.solids.map(one => one.mesh));
  return {
    group,
    update(path, t) {
      const {when} = path.timeline;
      const lit = path.litAt(t);
      start.lit(lit);
      screen.lit(lit);
      const {up, wave, on} = path.nightAt(t);
      const go = when('edit2', 0.6);
      const stand = softEase(go, when('edit2', 0.86), t);
      const size = mix(1, 6.4, softEase(go + 0.1, when('city', 0.12), t));
      start.line.set(['从', '前', '有', '座', t < when('edit2', 0.24) ? '山' : t >= when('edit2', 0.44) && t < go ? '城' : '']);
      start.paper.solid.mesh.visible = wave < 0.5; // 路面自己会从白纸变成柏油
      const at: V3 = [mix(2, -1.6, stand), mix(0.02, size * 0.43, stand), mix(0, -7.5, stand)];
      city.update(t, up, wave, on, ease(when('edit2', 0.72), when('city', 0.1), t), {at, size, tilt: stand});
      city.hero.mesh.visible = t >= go;
      const rise = ease(0.45, 1, up);
      deck.visible = screen.page.visible = moon.mesh.visible = up > 0.3;
      deck.position.set(TOWER[0], TOWER[1] * rise, TOWER[2]);
      screen.page.position.set(CITY_LEAF.at[0], CITY_LEAF.at[1] - TOWER[1] * (1 - rise), CITY_LEAF.at[2]);
      tower.update(t, path.talkAt(t));
      shadow.refresh();
    },
    dispose() {
      shadow.dispose();
      for (const one of solids) one.dispose();
    },
  };
}

function star(stage: Stage): Scene {
  const {three} = stage;
  const group = new three.Group();
  const front = new three.Group();
  const page = new three.Group();
  page.rotation.x = -Math.PI / 2;
  const paper = createPaper(stage, 1400, 1400, 0.05, [0, 0, 0], true);
  const line = createLine(stage, [['从'], ['前'], ['有'], ['座', '颗'], ['城', '星']]);
  page.add(paper.solid.mesh, ...line.solids.map(one => one.mesh));
  const sheet = leaf(stage, STAR_LEAF, '从前有颗星', [0.75, 0.5, 0.26]);
  const sky = createSpace(stage);
  const star = createStar(stage, SPACE_EYE);
  const yard = new three.Group();
  yard.position.set(...DESK);
  yard.add(...star.local.map(one => one.mesh));
  front.add(star.dust.points);
  const papers: Solids[] = [paper.solid, ...line.solids, ...sheet.solids];
  const shadow = createShadow(stage, [...star.casters, sheet.paper.solid], {center: [0, 0, 0], reach: 2.2, size: 3072});
  shadow.cover(...star.local, ...star.far, ...sheet.solids);
  group.add(shadow.mesh, page, sheet.page, yard, ...star.far.map(one => one.mesh));
  return {
    group,
    front,
    sky: sky.mesh,
    update(path, c, t, height) {
      const {when} = path.timeline;
      const lit = path.litAt(c);
      paper.lit.value = line.lit.value = 0;
      sheet.lit(lit);
      const [glowAt, go] = [when('edit3', 0.56), when('edit3', 0.7)];
      // 夜色先从字底下洇开，盖过整个字以后，字才亮成金
      const spread = Math.max(0, c - glowAt);
      const hole = c < glowAt ? -9 : -0.9 + 2.1 * softEase(0, 0.42, spread) + 26 * (Math.max(0, spread - 0.4) / 1.5) ** 2.2;
      paper.hole.value = hole;
      page.visible = hole < 60;
      const keep = (slot: number, char: string) => (2 - (slot - 2) - 0.6 > hole ? char : '');
      const [del1, del2, add1, add2] = [when('edit3', 0.16), when('edit3', 0.25), when('edit3', 0.4), when('edit3', 0.52)];
      line.set([keep(0, '从'), keep(1, '前'), keep(2, '有'), c < del2 ? '座' : c >= add1 ? keep(3, '颗') : '', c < del1 ? '城' : c >= add2 && c < glowAt ? '星' : '']);
      const wiped = t >= when('edit4', 0.27) ? 2 : t >= when('edit4', 0.16) ? 1 : 0;
      sheet.line.set(['从', '前', '有', wiped > 1 ? '' : '颗', wiped > 0 ? '' : '星']);
      const run = path.runAt(t);
      star.update(c, {
        turn: ease(glowAt + 0.2, go + 0.1, c),
        gone: c < glowAt ? 1.2 : clamp01((c - go - 0.12) / 0.6) * 1.1,
        rise: ease(glowAt, go + 0.3, c),
        nod: path.talkAt(c) > 0 ? 1 : 0.4,
        travel: softEase(go, when('space', 0.8), c),
        alpha: ease(go + 0.1, go + 0.4, c) * mix(0.35, 1.1, ease(when('space', 0.1), when('space', 0.6), c)) * (1 - ease(when('space', 0.93), when('lamp', 0.24), c)),
        height,
        scale: 1 / run.orbit.farAt(t),
      });
      if (c < glowAt) star.hero.mesh.visible = false;
      shadow.refresh();
    },
    dispose() {
      shadow.dispose();
      sky.dispose();
      star.dispose();
      for (const one of papers) one.dispose();
    },
  };
}

export const world: World<TalePath> = {
  story,
  air: {haze: 0.004, veil: 0.35, disc: 0, stars: 0},
  look: cinema({
    grade(t, path) {
      const c = path.clockAt(t);
      const {world: which} = path.runAt(t);
      return mixGrade(flat, which === 0 ? mixGrade(scroll, candle, path.duskAt(c)) : which === 1 ? mixGrade(scroll, neon, path.nightAt(c).on) : cosmos, path.litAt(c));
    },
    extras: stage => ({volume: createMist(stage)}),
  }),
  createPath,
  build(stage) {
    const {three} = stage;
    const sky = createSky(three, stage.noise, stage.air);
    sky.mesh.scale.setScalar(0.12); // 收进最远能看到的范围里
    const scenes = [mountains(stage), town(stage), star(stage)];
    const cursor = createCursor(stage);
    const red = new three.Group();
    red.add(...cursor.solids.map(one => one.mesh));
    const title = createText(three, {text: 'PromptFrame', size: 0.4, weight: 700, color: INK, spacing: 0.02, align: 'left', sharp: 260});
    const slogan = createText(three, {text: '你说一句，它拍一部。', size: 0.27, weight: 400, color: [0.1, 0.09, 0.085], spacing: 0.03, align: 'left', sharp: 260});
    title.mesh.position.set(-2.46, -1.5, 0.01);
    slogan.mesh.position.set(-2.46, -1.98, 0.01);
    const card = new three.Group();
    card.rotation.x = -Math.PI / 2;
    card.add(title.mesh, slogan.mesh);
    const nailed = new three.Group();
    nailed.add(cursor.still);
    const front = [...scenes.flatMap(one => one.front ?? []), nailed];
    return {
      objects: [sky.mesh, ...scenes.flatMap(one => one.sky ?? []), ...scenes.map(one => one.group), red, card] as THREE.Object3D[],
      front,
      update(path, t, height) {
        const {when} = path.timeline;
        const run = path.runAt(t);
        const c = run.clock(t);
        scenes.forEach((scene, i) => {
          scene.group.visible = i === run.world;
          if (scene.front) scene.front.visible = i === run.world;
          if (scene.sky) scene.sky.visible = i === run.world;
          if (i !== run.world) return;
          run.orbit.place(t, scene.group);
          if (scene.front) run.orbit.place(t, scene.front);
          scene.update(path, c, t, height);
        });
        sky.mesh.visible = run.world !== 2;
        run.orbit.place(t, red);
        run.orbit.place(t, nailed);
        cursor.update(path.markAt, t, path.flyAt(t));
        card.visible = t > when('end');
        if (card.visible) {
          run.orbit.place(t, card);
          title.show(ease(when('end', 0.22), when('end', 0.42), t));
          slogan.show(ease(when('end', 0.34), when('end', 0.54), t));
        }
        const air = stage.air.uniforms.uAir.value;
        const lit = path.litAt(c);
        const reach = Math.min(run.orbit.farAt(t), 22); // 倒带退得很高的时候别全糊在雾里
        air.set(
          (run.world === 0 ? 0.0085 * ease(when('open', 0.6), when('fly', 0), c) : run.world === 1 ? 0.0075 : 0) * reach * lit,
          run.world === 0 ? 0.35 : 0.1,
          0,
          run.world === 1 ? 0.8 * path.nightAt(c).on : 0,
        );
      },
      dispose() {
        sky.dispose();
        cursor.dispose();
        title.dispose();
        slogan.dispose();
        for (const one of scenes) one.dispose();
      },
    };
  },
};
