/**
 * 第一个世界：从白纸上长出来的青绿山水。
 * 石青压顶、石绿在腰、赭石在脚，山棱描金；纸的留白就是云海。
 */
import type * as THREE from 'three';
import {ease, mix, seededRandom, type V3} from '../../stage/maths';
import {createSolids, type Solids} from '../../stage/solids';
import type {Stage} from '../../stage/types';
import {glyphGeometry} from './page';

/** 山石的颜色和皴法。H 是离山脚多高，单位和世界一样 */
const ROCK = /* glsl */ `
vec3 mineral(vec3 p, vec3 up, float crest, float top, out float gold){
  vec3 strand = p*vec3(1., .22, 1.);                               // 顺着山势往下拖的皴笔
  vec4 big = noiseOn(p*.03, up), mid = noiseOn(strand*.17, up), fine = noiseOn(strand*.75, up);
  float h = clamp(p.y/top, 0., 1.) + (big.r - .5)*.42 + (mid.g - .5)*.2;
  vec3 ochre = vec3(.36, .20, .085), green = vec3(.075, .27, .165), blue = vec3(.018, .092, .235);
  vec3 c = mix(ochre, green, smoothstep(.10, .38, h));
  c = mix(c, blue, smoothstep(.44, .78, h));
  c = mix(c, c*1.5 + vec3(.035, .05, .045), smoothstep(.52, .78, fine.g)*.55);   // 矿物颜料薄的地方透出绢色
  c *= .5 + .75*mid.g;
  c *= mix(1., .2, smoothstep(.55, .02, crest));                    // 山褶里积墨
  gold = smoothstep(.955, .985, crest)*smoothstep(.18, .4, h)*smoothstep(.42, .55, mid.b + .12*fine.b);
  return c;
}`;

const FOLD = /* glsl */ `
float ridge(float x){ return 1. - abs(sin(x)); }
float crestAt(vec3 q, float seed){
  float a = atan(q.z, q.x), v = q.y;
  float one = ridge(a*2.5 + seed + v*1.1), two = ridge(a*5.5 - v*2.3 + seed*3.);
  return max(one, two*.93);
}`;
const ridge = (x: number) => 1 - Math.abs(Math.sin(x));

/** 一座山：底半径 1，高 1，顶圆身陡，竖着起褶。seed 换一个样子 */
function peakRadius(seed: number, a: number, v: number) {
  const body = Math.sqrt(Math.max(0, 1 - v ** 2.7)) * (1 - 0.3 * v);
  const fold = 0.74 + 0.24 * ridge(a * 2.5 + seed + v * 1.1) + 0.13 * ridge(a * 5.5 - v * 2.3 + seed * 3);
  const ledge = 1 + 0.05 * Math.sin(v * 21 + Math.sin(a * 2 + seed) * 2) + 0.025 * Math.sin(v * 47 + a * 3);
  return body * fold * ledge;
}
function peakGeometry(three: typeof THREE, seed: number, flat = 1) {
  const [across, up] = [144, 72];
  const position: number[] = [];
  const index: number[] = [];
  for (let j = 0; j <= up; j += 1) {
    const v = (j / up) ** 0.9;
    for (let i = 0; i <= across; i += 1) {
      const a = (i / across) * Math.PI * 2;
      const r = peakRadius(seed, a === Math.PI * 2 ? 0 : a, Math.min(v, flat)) * (v > flat ? 1 - (v - flat) / (1 - flat) : 1);
      position.push(Math.cos(a) * r, Math.min(v, flat), Math.sin(a) * r);
      if (i < across && j < up) {
        const k = j * (across + 1) + i;
        index.push(k, k + across + 1, k + 1, k + 1, k + across + 1, k + across + 2);
      }
    }
  }
  const geometry = new three.BufferGeometry();
  geometry.setAttribute('position', new three.Float32BufferAttribute(position, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  const normal = geometry.getAttribute('normal'); // 接缝两边的法线取平均
  for (let j = 0; j <= up; j += 1) {
    const [p, q] = [j * (across + 1), j * (across + 1) + across];
    const n = new three.Vector3(normal.getX(p) + normal.getX(q), normal.getY(p) + normal.getY(q), normal.getZ(p) + normal.getZ(q)).normalize();
    normal.setXYZ(p, n.x, n.y, n.z);
    normal.setXYZ(q, n.x, n.y, n.z);
  }
  return geometry;
}

/** 一棵松：一段干，几层摊开的叶 */
function pineGeometry(three: typeof THREE) {
  const parts: THREE.BufferGeometry[] = [new three.CylinderGeometry(0.035, 0.06, 0.9, 5).translate(0, 0.45, 0)];
  for (const [x, y, z, r] of [[0.08, 0.5, 0.05, 0.36], [-0.12, 0.7, -0.05, 0.3], [0.05, 0.92, 0.02, 0.22]] as const)
    parts.push(new three.SphereGeometry(r, 9, 5).scale(1, 0.34, 1).translate(x, y, z));
  return merge(three, parts);
}
function merge(three: typeof THREE, parts: THREE.BufferGeometry[]) {
  const flat = parts.map(part => (part.index ? part.toNonIndexed() : part));
  const out = new three.BufferGeometry();
  for (const name of ['position', 'normal']) {
    const all = flat.map(part => part.getAttribute(name).array as Float32Array);
    const data = new Float32Array(all.reduce((sum, one) => sum + one.length, 0));
    let at = 0;
    for (const one of all) {
      data.set(one, at);
      at += one.length;
    }
    out.setAttribute(name, new three.BufferAttribute(data, 3));
  }
  for (const one of [...parts, ...flat]) one.dispose();
  return out;
}

type Hill = {x: number; z: number; r: number; h: number; turn: number; kind: number; wait: number};

export function createHills(stage: Stage, input: {spine: V3[]; temple: V3; hero: V3}) {
  const {three} = stage;
  const random = seededRandom(stage.seed + 7);
  const kinds = [1.3, 4.1, 8.6];
  /** 离飞行路线多远 */
  const clear = (x: number, z: number) => {
    let best = Infinity;
    for (let i = 0; i < input.spine.length - 1; i += 1) {
      const [a, b] = [input.spine[i]!, input.spine[i + 1]!];
      const [dx, dz] = [b[0] - a[0], b[2] - a[2]];
      const u = Math.min(1, Math.max(0, ((x - a[0]) * dx + (z - a[2]) * dz) / (dx * dx + dz * dz || 1)));
      best = Math.min(best, Math.hypot(x - a[0] - dx * u, z - a[2] - dz * u));
    }
    return best;
  };
  const hills: Hill[] = [];
  const add = (x: number, z: number, r: number, h: number) => {
    hills.push({x, z, r, h, turn: random() * 6.28, kind: Math.floor(random() * 3), wait: Math.min(1, Math.hypot(x, z) / 150)});
  };
  // 路两边先摆贴身的细峰，再往外摆大山
  for (let tries = 0; tries < 5200 && hills.length < 190; tries += 1) {
    const near = hills.length < 70;
    const x = (random() - 0.5) * (near ? 34 : 150);
    const z = mix(12, -150, random());
    const r = near ? 1.3 + 2.1 * random() : 4 + 7 * random();
    const h = near ? 7 + 9 * random() : 12 + 17 * random();
    const away = clear(x, z);
    if (away < r + (near ? 1.5 : 7)) continue;
    if (Math.hypot(x - input.temple[0], z - input.temple[2]) < r + 9) continue;
    if (z > -6 && Math.abs(x) < 9 + r) continue; // 开头那行字周围留白
    if (hills.some(one => Math.hypot(one.x - x, one.z - z) < (one.r + r) * 0.72)) continue;
    add(x, z, r, h);
  }
  // 庙背后的靠山，和庙脚下的平顶山
  const [tx, ty, tz] = input.temple;
  for (const [x, z, r, h] of [[-11, -9, 7, 25], [10.5, -10, 7.5, 29], [0.5, -19, 9, 36], [-20, -3, 6, 19], [20, -1, 6, 17]] as const)
    add(tx + x, tz + z, r, h);
  const mesa = {r: 8.6, h: ty / 0.5};
  const make = (kind: number, list: Hill[], geometry: THREE.BufferGeometry) => {
    const solid = createSolids(stage, {
      geometry,
      count: Math.max(1, list.length),
      color: [0.1, 0.3, 0.2],
      roughness: 0.82,
      uniforms: {uSeed: {value: kinds[kind]!}},
      declare: `uniform float uSeed; ${FOLD}\n${ROCK}`,
      surface: /* glsl */ `
        float gold; albedo = mineral(vHome, nHome, crestAt(vLocal, uSeed), vSize.y/vUnit, gold);
        n = bumped(n, vHome*vec3(.3, .075, .3), .5*vUnit, nHome); n = bumped(n, vHome*vec3(1.3, .4, 1.3), .05*vUnit, nHome);
        albedo = mix(albedo, vec3(.95, .58, .16), gold*.9); metal = gold*.8; rough = mix(.85, .34, gold);
        glow = albedo*vec3(.16, .15, .13)*(1. - gold);`,
      pick: i => [list[i]?.wait ?? 0, 0, 0, 0],
    });
    return solid;
  };
  const groups = kinds.map((seed, kind) => {
    const list = hills.filter(one => one.kind === kind);
    return {list, solid: make(kind, list, peakGeometry(three, seed))};
  });

  const table = make(1, [{x: tx, z: tz, r: mesa.r, h: mesa.h, turn: 0.6, kind: 1, wait: 0.7}], peakGeometry(three, kinds[1]!, 0.5));

  // 松树长在褶脊上
  const spots: {hill: Hill; at: V3; size: number; lean: number}[] = [];
  for (let i = 0; spots.length < 2600 && i < 9000; i += 1) {
    const hill = hills[Math.floor(random() * hills.length)]!;
    const a = random() * 6.28;
    const v = 0.35 + 0.62 * random() ** 0.8;
    const r = peakRadius(kinds[hill.kind]!, a, v) * hill.r;
    if (ridge(a * 2.5 + kinds[hill.kind]! + v * 1.1) < 0.45) continue;
    const [c, s] = [Math.cos(hill.turn), Math.sin(hill.turn)];
    const [x, z] = [Math.cos(a) * r, Math.sin(a) * r];
    spots.push({hill, at: [hill.x + x * c + z * s, v * hill.h - 0.12, hill.z - x * s + z * c], size: 0.55 + 0.75 * random(), lean: random() * 6.28});
  }
  const pines = createSolids(stage, {
    geometry: pineGeometry(three),
    count: spots.length,
    color: [0.03, 0.12, 0.05],
    roughness: 0.9,
    surface: `float leaf = step(.34, length(vLocal.xz)*2. + step(.42, vLocal.y)); albedo = mix(vec3(.09, .04, .02), mix(vec3(.012, .075, .04), vec3(.05, .2, .07), vPick.x), leaf);
      albedo *= .6 + .8*smoothstep(-.4, 1., n.y); n = homeBump(n, 1.6, .25);`,
  });

  // 主峰就是那个「山」字
  const word = createSolids(stage, {
    geometry: glyphGeometry(three, '山', 0.17, 0.014, 10),
    color: [0.02, 0.02, 0.02],
    roughness: 0.8,
    uniforms: {uTurn: {value: 0}, uTall: {value: 1}},
    declare: `uniform float uTurn; uniform float uTall; ${ROCK}`,
    surface: /* glsl */ `
      vec3 q = vec3(vLocal.x, vLocal.y + .5, vLocal.z)*uTall; float gold;
      vec3 stone = mineral(q, nHome, .5 + .5*noiseOn(q*.12, nHome).g, uTall*.95, gold);
      n = normalize(mix(n, bumped(n, vHome*vec3(.3, .1, .3), .35*vUnit, nHome), uTurn));
      albedo = mix(vec3(.022, .019, .018), stone, uTurn);
      glow = stone*vec3(.10, .11, .13)*uTurn; rough = .8; metal = 0.;`,
  });

  const solids: Solids[] = [...groups.map(one => one.solid), table, pines, word];
  return {
    solids,
    /** up：山长出来多少，0 到 1；远处的晚一点 */
    hero: word,
    update(up: number, turn: number, hero: {at: V3; size: number; tilt: number}) {
      const riseOf = (hill: Hill) => ease(hill.wait * 0.45, hill.wait * 0.45 + 0.55, up);
      for (const {list, solid} of groups) {
        solid.mesh.visible = up > 0.001;
        list.forEach((hill, i) => {
          const rise = riseOf(hill);
          solid.place(i, [hill.x, -hill.h * (1 - rise) - 0.02, hill.z], [hill.r * mix(0.5, 1, rise), hill.h, hill.r * mix(0.5, 1, rise)], [0, hill.turn, 0]);
        });
        solid.commit();
      }
      const lifted = ease(0.3, 0.9, up);
      table.mesh.visible = up > 0.001;
      table.place(0, [tx, -mesa.h * (1 - lifted), tz], [mesa.r, mesa.h, mesa.r], [0, 0.6, 0]);
      table.commit();
      pines.mesh.visible = up > 0.3;
      spots.forEach((one, i) => {
        const rise = riseOf(one.hill);
        const s = one.size * ease(0.75, 1, rise);
        pines.place(i, [one.at[0], one.at[1] - one.hill.h * (1 - rise), one.at[2]], [s, s, s], [0, one.lean, 0]);
      });
      pines.commit();
      word.uniforms.uTurn!.value = turn;
      word.uniforms.uTall!.value = hero.size;
      word.place(0, hero.at, [hero.size, hero.size, hero.size], [(-Math.PI / 2) * (1 - hero.tilt), 0, 0]);
      word.commit();
    },
  };
}
