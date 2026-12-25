/** 第二个世界：从白纸上拔起来的城。墨色一圈圈漫开，天就黑了，窗子一扇扇亮。 */
import {ease, seededRandom, type V3} from '../../stage/maths';
import {createSolids, type Solids} from '../../stage/solids';
import type {Stage} from '../../stage/types';
import {createClay} from './clay';
import {glyphGeometry} from './page';

/** 尽头那座钟楼：站在大街正中间 */
export const TOWER: V3 = [27, 30, -104];
/** 街在哪：竖街 x = 6k + 3，横街 z = 8m */
const [PX, PZ] = [6, 8];

/** 夜色从开头那行字往外漫：1 是夜里，0 还是白纸 */
const NIGHT = 'uniform float uWave; float nightAt(vec3 p){ return smoothstep(0., 9., uWave - length(p.xz - vec2(1., -3.))); }';
const HASH = 'float hash1(vec3 p){ p = fract(p*.3183099 + .1); p *= 17.; return fract(p.x*p.y*p.z*(p.x + p.y + p.z)); }';
/** 一面墙上的窗。f 是墙上的位置，返回亮多少（xyz）和是不是玻璃（w） */
const WINDOWS = /* glsl */ `
vec4 windows(vec2 f, vec2 cell, vec2 open, float some, vec3 seed, float rows){
  vec2 q = f/cell; float x = stripe(q.x + open.x*.5, open.x), y = stripe(q.y - (1. - open.y)*.5, open.y);
  vec3 id = vec3(floor(q.x + open.x*.5)*(1. - rows), floor(q.y), 0.) + seed*vec3(71., 37., 91.);
  float keep = fadeDetail(q), pick = hash1(id), on = step(pick, some), glass = x*y;
  vec3 tone = mix(vec3(1.9, .92, .34), vec3(1.5, 1.2, .85), step(.72, fract(pick*17.3)));
  tone = mix(tone, vec3(.45, .95, 1.25), step(.94, fract(pick*31.7)));
  float strong = .35 + 1.1*fract(pick*53.)*fract(pick*53.);
  vec3 near = tone*strong*on*glass*(.8 + .2*hash1(id + 3.)), far = vec3(1.6, .9, .42)*some*open.x*open.y*.62;
  return vec4(mix(far, near, keep), glass);
}`;

export function createCity(stage: Stage) {
  const {three} = stage;
  const random = seededRandom(stage.seed + 31);
  const wave = {value: 0};
  const own = {uWave: wave};
  type House = {x: number; z: number; w: number; d: number; h: number; base: number; pick: number[]};
  const houses: House[] = [];
  const fromTower = (x: number, z: number) => Math.hypot(x - TOWER[0], z - TOWER[2]);
  for (let i = -11; i <= 19; i += 1)
    for (let j = -24; j <= 3; j += 1) {
      const [cx, cz] = [i * PX, j * PZ + PZ / 2];
      if (cz > -10 && cz < 30 && Math.abs(cx - 0.5) < 9) continue; // 开头那行字周围留白
      if (Math.abs(cx - TOWER[0]) < 8 && Math.abs(cz - TOWER[2]) < 9) continue;
      const cuts = random() < 0.3 ? 1 : random() < 0.65 ? 2 : 3;
      for (let k = 0; k < cuts; k += 1) {
        const d = 5.5 / cuts;
        const parts = random() < 0.35 ? 2 : 1;
        for (let m = 0; m < parts; m += 1) {
          const w = 3.5 / parts;
          const near = Math.exp(-fromTower(cx, cz) / 34);
          const h = 2.6 + 5.5 * random() ** 1.4 + 17 * near * random() ** 1.2 + (random() < 0.04 ? 9 : 0);
          const house: House = {
            x: cx - 1.75 + w * (m + 0.5),
            z: cz - 2.75 + d * (k + 0.5),
            w: w * (0.9 + 0.08 * random()),
            d: d * (0.9 + 0.08 * random()),
            h,
            base: 0,
            pick: [random(), 0.2 + 0.5 * random(), random(), random()],
          };
          if (fromTower(house.x, house.z) < 26 && house.z > TOWER[2]) house.h = Math.min(house.h, 17);
          houses.push(house);
          if (house.h > 6 && random() < 0.6) {
            // 退台
            const s = 0.5 + 0.25 * random();
            houses.push({
              ...house,
              w: house.w * s,
              d: house.d * s,
              h: house.h * (0.14 + 0.2 * random()),
              base: house.h,
              pick: [random(), house.pick[1]!, house.pick[2]!, random()],
            });
          } else if (random() < 0.7) {
            houses.push({
              x: house.x + (random() - 0.5) * house.w * 0.4,
              z: house.z + (random() - 0.5) * house.d * 0.4,
              w: 0.5 + 0.5 * random(),
              d: 0.5 + 0.5 * random(),
              h: 0.25 + 0.4 * random(),
              base: house.h,
              pick: [0.99, 0, house.pick[2]!, random()],
            });
          }
        }
      }
    }
  const WALL = /* glsl */ `
      vec3 s = vSize/vUnit, an = abs(nHome); float night = nightAt(vHome), high = vLocal.y*s.y;
      vec3 stone = mix(mix(vec3(.045, .058, .085), vec3(.10, .062, .05), step(.6, vPick.z)), vec3(.10, .105, .115), step(.85, vPick.z));
      albedo = mix(vec3(.84, .81, .75), stone*(.75 + .5*homeNoise(.35).g), night); rough = .8;
      if (an.y < .5) {
        vec2 f = an.x > .5 ? vec2(vLocal.z*s.z, high) : vec2(vLocal.x*s.x, high);
        vec4 w = vPick.x < .3 ? windows(f, vec2(.9, .42), vec2(.94, .5), vPick.y, vPick.zwx, 1.)
               : vPick.x < .68 ? windows(f, vec2(.30, .40), vec2(.56, .58), vPick.y, vPick.zwx, 0.)
               : windows(f, vec2(.24, .46), vec2(.5, .86), vPick.y*.8, vPick.zwx, 0.);
        if (vPick.x > .97) w = vec4(0.);
        albedo = mix(albedo, mix(vec3(.62, .6, .57), vec3(.012, .02, .035), night), w.w*.9); rough = mix(rough, .12, w.w*night);
        glow = w.rgb*night*smoothstep(.0, .5, uLights - vPick.w*.7);
        float shop = (1. - smoothstep(.42, .46, high))*step(vHome.y, .5)*stripe(f.x*1.1 + .06, .88); // 临街的店面
        glow = mix(glow, vec3(1.35, .68, .26)*(.18 + .95*hash1(vec3(floor(f.x*1.1 + .06), vPick.wz*90.)))*(.55 + .45*stripe(f.x*4.4 + .1, .84))*night, shop);
        glow += vec3(.9, .5, .2)*.055*exp(-vHome.y*.9)*night;                     // 街灯把楼脚烘亮
      }`;
  const lights = {value: 0};
  const box = new three.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const blocks = createSolids(stage, {
    geometry: box,
    count: houses.length,
    color: [0.8, 0.8, 0.8],
    uniforms: {...own, uLights: lights},
    declare: `uniform float uLights; ${NIGHT}\n${HASH}\n${WINDOWS}`,
    surface: WALL,
    pick: i => houses[i]!.pick,
  });

  // ---------------------------------------------------------------- 「城」字本身就是一座楼
  const word = createSolids(stage, {
    geometry: glyphGeometry(three, '城', 0.2, 0.008, 10),
    color: [0.02, 0.02, 0.02],
    roughness: 0.7,
    uniforms: {...own, uTurn: {value: 0}, uTall: {value: 1}, uLights: lights},
    declare: `uniform float uTurn; uniform float uTall; uniform float uLights; ${NIGHT}\n${HASH}\n${WINDOWS}`,
    surface: /* glsl */ `
      vec3 ink = vec3(.022, .019, .018), an = abs(normalize(vHomeN)); vec2 f = (abs(nHome.z) > .5 ? vLocal.xy : abs(nHome.x) > .5 ? vLocal.zy : vLocal.xz)*uTall;
      vec4 w = windows(f, vec2(.19, .22), vec2(.55, .6), .82, vec3(.3, .6, .2), 0.);
      albedo = mix(ink, vec3(.05, .06, .085), uTurn); glow = w.rgb*uTurn*smoothstep(.0, .4, uLights)*1.15; rough = mix(.7, .3, uTurn);`,
  });

  // ---------------------------------------------------------------- 路面
  const road = createSolids(stage, {
    geometry: new three.PlaneGeometry(1400, 1400).rotateX(-Math.PI / 2),
    color: [0.8, 0.8, 0.8],
    uniforms: {...own, uLights: lights},
    declare: `uniform float uLights; ${NIGHT}`,
    surface: /* glsl */ `
      vec2 p = vHome.xz; float night = nightAt(vHome); vec2 q = vec2(p.x - 3., p.y)/vec2(6., 8.), away = abs(fract(q + .5) - .5)*vec2(6., 8.);
      float street = 1. - smoothstep(1.12, 1.16, min(away.x, away.y)); float keep = fadeDetail(p*1.2);
      vec4 g = homeNoise(.31), f = homeNoise(2.1);
      vec3 stone = mix(vec3(.055, .055, .062), vec3(.018, .021, .028), street)*(.7 + .6*g.g);
      float dash = max(step(away.x, .025)*stripe(p.y*.9, .5)*step(1.1, away.y), step(away.y, .025)*stripe(p.x*.9, .5)*step(1.1, away.x))*keep;
      stone += vec3(.3, .28, .22)*dash;
      albedo = mix(vec3(.86, .82, .74), stone, night);
      float wet = smoothstep(.45, .62, g.r)*street; rough = mix(.9, mix(.55, .1, wet), night); if (night > .01) n = homeBump(n, 1.3, .004*(1. - wet));
      vec2 c = vec2(abs(away.x - 1.2), abs(fract(p.y/4.) - .5)*4.), e = vec2(abs(away.y - 1.2), abs(fract(p.x/3.) - .5)*3.);
      float pool = exp(-dot(c, c)*.9) + .7*exp(-dot(e, e)*.9);
      glow = vec3(1.15, .56, .19)*pool*(.10 + .34*wet)*night*uLights;`,
  });

  // ---------------------------------------------------------------- 街灯、车灯、招牌
  const posts: V3[] = [];
  for (let k = -3; k <= 8; k += 1)
    for (let z = 18; z > -96; z -= 4)
      for (const s of [-1, 1]) {
        const x = k * PX + 3 + s * 1.2;
        if (((z % PZ) + PZ) % PZ < 1.2 || (z > -9 && Math.abs(x) < 6)) continue;
        posts.push([x, 0, z]);
      }
  const post = createClay(three);
  post.turned([0.05, 0.055, 0.06], [[0.035, 0], [0.03, 0.05], [0.014, 0.1], [0.012, 0.92]], {rough: 0.5}, 10);
  post.ball([3.4, 1.75, 0.62], [0.05, 0.06, 0.05], {at: [0, 0.98, 0], lamp: true});
  const lamps = post.build(stage, 'if (glow.r > 0.) glow *= uLights;', {count: posts.length, uniforms: {uLights: lights}, declare: 'uniform float uLights;'});

  const CARS = 1100;
  const cars = Array.from({length: CARS}, (_, i) => {
    const along = i % 3 !== 0;
    const way = random() < 0.5 ? 1 : -1;
    const lane = along ? (i % 4 === 1 ? [3, 27][i % 8 === 1 ? 0 : 1]! : Math.floor(random() * 13) * PX - 33) : i % 2 ? -56 : -Math.floor(random() * 14) * PZ;
    return {along, way, lane: lane + way * (0.3 + 0.25 * Math.floor(random() * 2)), from: random() * 150, speed: 5 + 5 * random(), high: 0.09 + 0.03 * random()};
  });
  const traffic = createSolids(stage, {
    geometry: new three.BoxGeometry(1, 1, 1),
    count: CARS,
    color: [1, 1, 1],
    pick: i => [cars[i]!.way > 0 ? 1 : 0, random(), 0, 0],
    uniforms: {uLights: lights},
    declare: 'uniform float uLights;',
    surface: 'albedo = vec3(0.); metal = 1.; rough = 1.; glow = mix(vec3(2.6, 2.3, 1.7), vec3(2.4, .8, .12), vPick.x)*(.6 + .6*vPick.y)*uLights;',
  });
  const SIGNS = houses
    .filter(one => one.base === 0 && one.h > 5)
    .sort((a, b) => a.pick[3]! - b.pick[3]!)
    .slice(0, 150);
  const signs = createSolids(stage, {
    geometry: new three.BoxGeometry(1, 1, 1),
    count: SIGNS.length,
    color: [1, 1, 1],
    uniforms: {uLights: lights},
    declare: `uniform float uLights; ${HASH}`,
    surface: `vec3 s = vSize/vUnit; vec2 f = vec2(max(abs(vLocal.x*s.x), abs(vLocal.z*s.z)), vLocal.y*s.y); float mark = step(.3, hash1(vec3(floor(f.y*4.), vPick.zw*50.)))*stripe(f.y*4., .72);
      vec3 tone = vPick.x < .4 ? vec3(.1, 1.5, 1.4) : vPick.x < .75 ? vec3(2.2, 1.1, .2) : vec3(1.5, 1.4, 1.2); albedo = vec3(.01); glow = tone*(.25 + mark)*uLights*(.8 + .2*sin(uTime*3. + vPick.y*40.));`,
  });

  const solids: Solids[] = [blocks, word, road, lamps, traffic, signs];
  return {
    solids,
    casters: [blocks, word],
    hero: word,
    /** up：楼长起来多少；night：夜色漫出去多远；on：灯亮了多少 */
    update(t: number, up: number, night: number, on: number, turn: number, hero: {at: V3; size: number; tilt: number}) {
      wave.value = night;
      lights.value = on;
      houses.forEach((one, i) => {
        const far = Math.min(1, Math.hypot(one.x, one.z) / 130);
        const rise = ease(far * 0.5, far * 0.5 + 0.45, up);
        const swell = rise * (1 + 0.09 * Math.sin(Math.min(1, rise) * Math.PI));
        blocks.place(i, [one.x, one.base * swell - (rise < 0.001 ? 1 : 0), one.z], [one.w, Math.max(0.001, one.h * swell), one.d]);
      });
      blocks.commit();
      const live = up > 0.02;
      for (const one of [lamps, traffic, signs]) one.mesh.visible = live && on > 0.01;
      if (live) {
        posts.forEach((at, i) => lamps.place(i, at, [1, ease(0.2, 0.6, up), 1]));
        lamps.commit();
        cars.forEach((car, i) => {
          const go = ((car.from + car.speed * t) % 150) * car.way;
          const at = car.way > 0 ? -125 + go : 25 + go;
          const side = -40 + ((car.from + car.speed * t) % 150);
          traffic.place(i, car.along ? [car.lane, car.high, at] : [car.way > 0 ? side : 70 - side, car.high, car.lane], car.along ? [0.2, 0.05, 0.62] : [0.62, 0.05, 0.2]);
        });
        traffic.commit();
        SIGNS.forEach((one, i) => {
          const s = i % 2 ? 1 : -1;
          signs.place(i, [one.x + s * (one.w / 2 + 0.12), one.h * 0.45, one.z + one.d * 0.3 * ((i % 3) - 1)], [0.2, Math.min(3, one.h * 0.34), 0.05]);
        });
        signs.commit();
      }
      word.uniforms.uTurn!.value = turn;
      word.uniforms.uTall!.value = hero.size;
      word.place(0, hero.at, [hero.size, hero.size, hero.size], [(-Math.PI / 2) * (1 - hero.tilt), 0, 0]);
      word.commit();
    },
  };
}
