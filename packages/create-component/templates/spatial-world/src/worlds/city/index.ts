/** 装配这个世界：楼、路灯、车流、湿路面、字和那点光。每帧把 path.ts 算好的结果交给它们。 */
import {createFloor} from '../../stage/floor';
import {clamp01, ease, mix, seededRandom, type V3} from '../../stage/maths';
import {createSky} from '../../stage/sky';
import {createShadow, createSolids} from '../../stage/solids';
import type {World} from '../../stage/types';
import {createWords} from '../../stage/words';
import {COLUMN, columnAt, columnHeight, createPath, type CityPath} from './path';
import {FOCUS, HOURS, PALETTE, PLACES, story} from './story';

const BLOCK = 5; //    一个街区多深
const LENGTH = 260; // 城市有多长
const REPEAT = 32; //  楼每隔这么多排重复一次（正好 160），收尾那扇窗才和开场一样
const LAMPS = 74;
const CARS = 56;

type Tower = {at: V3; size: V3; column: number; delay: number; look: number[]};

/** 楼的布局：大街两边各五排。离图表最近的 24 栋之后会走过去当柱子 */
function layout(seed: number): Tower[] {
  const towers: Tower[] = [];
  for (let row = 0; row * BLOCK < LENGTH; row += 1) {
    const random = seededRandom(seed + (row % REPEAT) * 31);
    const z = 9 - row * BLOCK;
    for (const side of [-1, 1]) {
      for (let line = 0; line < 5; line += 1) {
        const width = 3.1 + random() * 0.7;
        const tall = (line === 0 ? 5 : 6) + 13 * random() ** 2.2 + line * 1.2;
        // 第一排贴着大街，墙面对齐
        const x = side * (line === 0 ? 1.9 + width / 2 : 1.9 + 1.7 + line * 4.7);
        const depth = 3.3 + random() * 0.6;
        towers.push({at: [x, 0, z], size: [width, tall, depth], column: -1, delay: random(), look: [random(), random(), random(), random()]});
        // 有的楼上面再收进去一截，天际线才有层次
        if (random() < 0.55) towers.push({at: [x, tall, z], size: [width * 0.62, 1 + random() * 3.5, depth * 0.62], column: -1, delay: random(), look: [random(), random(), random(), random()]});
      }
    }
  }
  const candidates = towers.filter(one => one.at[1] === 0 && Math.abs(one.at[2] - PLACES.plaza[2]) < 26);
  HOURS.forEach((_, i) => {
    const [x] = columnAt(i);
    const near = candidates.filter(one => one.column < 0)
      .sort((a, b) => Math.hypot(a.at[0] - x, a.at[2] - PLACES.plaza[2]) - Math.hypot(b.at[0] - x, b.at[2] - PLACES.plaza[2]))[0];
    if (near) near.column = i;
  });
  return towers;
}

export const world: World<CityPath> = {
  story,
  createPath,

  build(stage) {
    const {three, air, noise, seed} = stage;
    const sky = createSky(three, noise, air);
    const lamp = {uLight: {value: new three.Vector3()}, uHero: {value: new three.Vector3(...PALETTE.hero)}};
    const city = {uOut: {value: 0}, uFocus: {value: 0}, uFocusX: {value: columnAt(FOCUS)[0]}};

    const towers = layout(seed);
    const box = () => new three.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    const buildings = createSolids(stage, {
      geometry: box(), count: towers.length, color: PALETTE.concrete, roughness: 0.55, pick: i => towers[i]!.look,
      uniforms: {...lamp, ...city, uWarm: {value: new three.Vector3(...PALETTE.warm)}, uCool: {value: new three.Vector3(...PALETTE.cool)}},
      declare: FACADE_DECLARE, surface: FACADE,
    });
    const lamps = createSolids(stage, {geometry: new three.SphereGeometry(0.06, 10, 8), count: LAMPS, color: [0, 0, 0], uniforms: city, declare: 'uniform float uOut;', surface: 'glow = vec3(5., 3.1, 1.5)*(1. - uOut);'});
    for (let i = 0; i < LAMPS; i += 1) lamps.place(i, [(i % 2 ? 1 : -1) * 1.72, 1.15, 6 - Math.floor(i / 2) * 5]);
    lamps.commit();
    // 车流只有灯：迎面是白的，同向是红的
    const cars = createSolids(stage, {geometry: new three.BoxGeometry(1, 1, 1), count: CARS, color: [0, 0, 0], surface: 'glow = vWorld.x < 0. ? vec3(3.4, 3.2, 2.8) : vec3(3.6, .35, .18);'});
    const hero = createSolids(stage, {geometry: new three.SphereGeometry(0.075, 20, 14), color: [0, 0, 0], uniforms: {...lamp, uPower: {value: 1}}, declare: 'uniform vec3 uHero; uniform float uPower;', surface: 'glow = uHero*uPower*1.6;'});
    const floor = createFloor(stage, {
      color: PALETTE.asphalt, wet: 0.75, rough: 0.5, uniforms: {...lamp, uGather: {value: 0}}, declare: 'uniform vec3 uLight; uniform vec3 uHero; uniform float uGather;', surface: STREET,
    });
    const words = createWords(stage, {small: stage.words.small ?? '', large: stage.words.large ?? '', color: PALETTE.words, at: PLACES.words, width: 15});
    const shadow = createShadow(stage, [buildings], {center: [0, 0, PLACES.plaza[2] + 4], reach: 34});
    shadow.cover(buildings, floor);
    const parts = [sky, buildings, lamps, cars, hero, floor, words, shadow];

    return {
      objects: [shadow.mesh, sky.mesh, buildings.mesh, lamps.mesh, cars.mesh, hero.mesh, floor.mesh, words.mesh],
      update(path, t) {
        const gather = path.gather(t);
        towers.forEach((tower, i) => {
          // 每栋错开一点出发，看起来是一栋接一栋走过去的
          const u = ease(0, 1, clamp01(gather * 1.5 - tower.delay * 0.5));
          let {at, size} = tower;
          if (tower.column >= 0) {
            const goal = columnAt(tower.column);
            at = [mix(at[0], goal[0], u), 0, mix(at[2], goal[2], u)];
            size = [mix(size[0], COLUMN.width, u), mix(size[1], columnHeight(tower.column), u), mix(size[2], COLUMN.width, u)];
          } else {
            // 图表四周和身后的楼沉下去，柱子才站得出来；天亮时身后的楼再长回来
            const front = ease(-64, -74, at[2]);
            const back = ease(-122, -134, at[2]);
            const sink = 1 - u * front * (1 - back * path.regrow(t)) * 0.999;
            at = [at[0], at[1] * sink - 0.08 * (1 - sink), at[2]];
            size = [size[0], size[1] * sink, size[2]];
          }
          buildings.place(i, at, size);
        });
        buildings.commit();
        for (let i = 0; i < CARS; i += 1) {
          const lane = i % 2 ? 1 : -1;
          const phase = ((i * 0.618034) % 1) * LENGTH;
          const z = 12 - ((((phase + t * lane * (5 + (i % 5))) % LENGTH) + LENGTH) % LENGTH);
          cars.place(i, [lane * (0.45 + (i % 3 === 0 ? 0.62 : 0)), 0.09, z], [0.2, 0.035, 0.05]);
        }
        cars.commit();
        lamp.uLight.value.set(...path.subjectAt(t));
        hero.place(0, path.subjectAt(t));
        hero.commit();
        hero.uniforms.uPower!.value = path.glow(t);
        city.uOut.value = path.lightsOut(t);
        city.uFocus.value = path.focus(t);
        floor.uniforms.uGather!.value = gather;
        const shown = path.words(t);
        words.update(shown.show, shown.dissolve);
        shadow.refresh();
      },
      resize: floor.setSize,
      dispose() { for (const part of parts) part.dispose(); },
    };
  },
};

// ---------------------------------------------------------------- 楼面：一格格窗，亮不亮由每栋楼的随机数和时间决定
const FACADE_DECLARE = /* glsl */ `
uniform vec3 uLight; uniform vec3 uHero; uniform vec3 uWarm; uniform vec3 uCool; uniform float uOut; uniform float uFocus; uniform float uFocusX;
float pick(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7)))*43758.5453); }`;
const FACADE = /* glsl */ `
  float wall = 1. - step(.5, abs(n.y));
  vec3 inside = vLocal*vSize;                                         // 以米为准的位置，楼变高时窗不会被拉长
  vec2 grid = vec2((abs(n.x) > .5 ? inside.z : inside.x) + 20., inside.y)/vec2(.36, .46);
  vec2 cell = floor(grid), part = fract(grid);
  float blur = max(fwidth(grid.x), fwidth(grid.y));
  float pane = smoothstep(.1, .1 + blur, part.x)*smoothstep(.9, .9 - blur, part.x)*smoothstep(.16, .16 + blur, part.y)*smoothstep(.84, .84 - blur, part.y);
  pane = mix(pane, .54, smoothstep(.5, 1.2, blur))*wall*step(.5, inside.y);
  float draw = pick(vec3(cell, floor(vPick.x*97.) + (abs(n.x) > .5 ? 7. : 3.)*sign(n.x + n.z)));
  // 熄灯从图表那边往外传，每扇窗自己再早晚一点
  float late = uOut*2.4 - abs(vWorld.z - ${PLACES.plaza[2].toFixed(1)})*.008 - draw*2.;
  float share = .2 + .34*vPick.y;
  float on = step(draw, share)*(1. - smoothstep(0., .12, late));
  on = mix(on, share*(1. - uOut), smoothstep(.6, 1.4, blur));          // 远处一扇窗小于一个像素，改用平均亮度
  float tone = pick(vec3(cell.yx, vPick.z*50.));
  vec3 lampColor = mix(uWarm, uCool, step(.82, tone))*(.35 + .9*tone);
  // 窗里不是一块平的光：上面亮、下面暗，有的拉着半截窗帘
  lampColor *= mix(.45, 1.25, part.y)*(1. - .55*step(.7, pick(cell.xyy))*step(.5, part.x));
  glow = lampColor*pane*on;
  albedo = mix(albedo*(.8 + .4*texture2D(uNoise, inside.xy*.23 + inside.z*.17).r), vec3(.02, .025, .035), pane);
  rough = mix(.62, .12, pane);
  // 图表里被点亮的那根，整根亮起来
  float focus = uFocus*(1. - step(.8, abs(vWorld.x - uFocusX)))*step(abs(vWorld.z - ${PLACES.plaza[2].toFixed(1)}), 1.);
  glow += focus*uHero*(.05 + .16*pane);
  glow *= 1. - .45*uFocus*(1. - focus);                                // 读字时别的柱子暗一点
  // 那点光照在经过的墙上
  vec3 to = uLight - vWorld;
  glow += (albedo + .03)*uHero*max(dot(n, normalize(to)), 0.)*.5/(.15 + dot(to, to));`;
const STREET = /* glsl */ `
  float road = 1. - smoothstep(1.52, 1.56, abs(p.x));
  float puddle = smoothstep(.42, .66, texture2D(uNoise, p*.09).r);
  wet = mix(.35, mix(.6, 1.15, puddle), road);
  rough = mix(.85, mix(.62, .12, puddle), road);
  float dash = (1. - smoothstep(.025, .035, abs(p.x)))*step(fract(p.y*.4), .5);
  float kerb = 1. - smoothstep(.02, .04, abs(abs(p.x) - 1.54));
  albedo = mix(uColor*1.8, albedo, road) + (dash*.22 + kerb*.08)*(1. - uGather*smoothstep(-66., -74., p.y));
  vec3 to = uLight - vWorld;
  glow += (albedo + .015)*uHero*.45*max(to.y, 0.)/(pow(dot(to, to) + .2, 1.2));`;
