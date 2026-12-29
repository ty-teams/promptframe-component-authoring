/**
 * 一层套一层：剪纸、铜机芯、晶洞、苔藓、黑漆金珠、白瓷，最里面是一颗刚发芽的种子。
 * 镜头一口气穿过五层，在最后一层停下来。
 *
 * 每个小世界是一个函数，都按半径 1 搭，开口朝镜头（+z），中间偏后留给下一层。
 * 换题目时只换这些函数：材质和颜色要一眼分得开，每层只留一种主角。
 */
import type * as THREE from 'three';
import {createAir} from '../../stage/air';
import {cinema, mixGrade, studio} from '../../stage/cinema';
import {curve, ease, hex, seededRandom, type V3} from '../../stage/maths';
import {createShadow, createSolids, type Solids} from '../../stage/solids';
import {sunAt} from '../../stage/timeline';
import type {Light, Path, Stage, World} from '../../stage/types';
import {createNest} from '../../stage/zoom';

/** 下一层放在这一层的哪里。最后一个是镜头最后看着的那一点 */
const HOLES: V3[] = [[0, 0, -0.1], [0.05, 0.02, -0.34], [-0.06, 0.05, -0.32], [0.04, 0.08, -0.32], [0, 0, -0.3], [0, 0.02, -0.42]];
const SUN = sunAt(46, -142);
const light = (sunColor: V3, zenith: V3, horizon: V3): Light => ({sun: SUN, sunColor, zenith, horizon, glow: [0, 0, 0], fog: 0});

/** 一个小世界：里面的东西、每帧怎么动 */
type Small = {light: Light; parts: Solids[]; move?(t: number): void};
type Build = (stage: Stage, random: () => number) => Small;

/** 带圆开口的球壳，朝镜头开口。outside、inside 各写一段 surface */
function shell(stage: Stage, color: V3, outside: string, inside: string, roughness = 0.6, metal = 0) {
  const geometry = new stage.three.SphereGeometry(1, 128, 96, 0, Math.PI * 2, 0.78, Math.PI - 0.78).rotateX(Math.PI / 2);
  return createSolids(stage, {geometry, color, roughness, metal, thin: true, surface: `if (gl_FrontFacing) { ${outside} } else { ${inside} }`});
}
/** 开口的边 */
const rim = (stage: Stage, color: V3, thick: number, roughness: number, metal = 0, surface = '') => {
  const one = createSolids(stage, {geometry: new stage.three.TorusGeometry(0.703, thick, 48, 320), color, roughness, metal, surface});
  one.place(0, [0, 0, 0.711]);
  return one;
};
/** 从球壳内壁往里长：给一个方向，算出位置和转角。会挡住开口的方向不要 */
function inward(three: typeof THREE, random: () => number, radius: number) {
  const d = new three.Vector3();
  do d.set(random() * 2 - 1, random() * 2 - 1, random() * 2 - 1); while (d.lengthSq() > 1 || d.lengthSq() < 0.05 || d.normalize().z > 0.55);
  const lean = d.clone().negate().add(new three.Vector3(random() - 0.5, random() - 0.5, random() - 0.5).multiplyScalar(0.5)).normalize();
  const turn = new three.Euler().setFromQuaternion(new three.Quaternion().setFromUnitVectors(new three.Vector3(0, 1, 0), lean));
  return {at: [d.x * radius, d.y * radius, d.z * radius] as V3, turn: [turn.x, turn.y, turn.z] as V3, depth: d.z};
}

const paper: Build = stage => {
  const {three} = stage;
  const COLORS = ['#fff1dc', '#ffd9b8', '#ffb199', '#ff8272', '#f2555a', '#c93450', '#8f2147'].map(hex);
  const sheets = COLORS.map((color, i) => {
    const sheet = new three.Shape().absarc(0, 0, 4, 0, Math.PI * 2, false);
    const edge = Array.from({length: 240}, (_, k) => {
      const a = (k / 240) * Math.PI * 2;
      const r = 0.94 - i * 0.085 + 0.05 * Math.sin(a * 5 + i * 1.7) + 0.028 * Math.sin(a * 9 - i * 2.3);
      return new three.Vector2(Math.cos(a) * r, Math.sin(a) * r);
    });
    if (i < 6) sheet.holes.push(new three.Path(edge));
    const one = createSolids(stage, {
      geometry: new three.ExtrudeGeometry(sheet, {depth: 0.012, bevelEnabled: false}), color, roughness: 0.9,
      surface: 'vec4 g = homeNoise(2.2); albedo *= .93 + .14*g.b; n = homeBump(n, 5., .0012);',
    });
    return one;
  });
  return {
    light: light([1.5, 1.4, 1.3], [0.085, 0.08, 0.1], [0.2, 0.16, 0.16]), parts: sheets,
    move: t => sheets.forEach((one, i) => { one.place(0, [0, 0, 0.36 - i * 0.13], [1, 1, 1], [0, 0, 0.1 * Math.sin(t * 0.5 + i)]); one.commit(); }),
  };
};

const brass: Build = (stage, random) => {
  const {three} = stage;
  const TEETH = 18;
  const outline = Array.from({length: TEETH * 4}, (_, k) => {
    const a = ((k + 0.5) / (TEETH * 4)) * Math.PI * 2;
    const r = k % 4 < 2 ? 1 : 0.86;
    return new three.Vector2(Math.cos(a) * r, Math.sin(a) * r);
  });
  const wheel = new three.Shape(outline);
  for (let k = 0; k < 5; k += 1) {
    const [a, b] = [(k / 5) * Math.PI * 2 + 0.14, ((k + 1) / 5) * Math.PI * 2 - 0.14];
    const gap = new three.Path().absarc(0, 0, 0.7, a, b, false);
    gap.absarc(0, 0, 0.26, b - 0.12, a + 0.12, true);
    wheel.holes.push(gap);
  }
  const gears = createSolids(stage, {
    geometry: new three.ExtrudeGeometry(wheel, {depth: 0.1, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 2}),
    count: 26, color: [0.9, 0.55, 0.2], metal: 1, roughness: 0.3,
    surface: `albedo = vPick.x < .55 ? albedo : vPick.x < .8 ? vec3(.85, .36, .2) : vec3(.75, .74, .7); float r = length(vLocal.xy); rough = .22 + .25*homeNoise(5.).g;
      vec3 away = dFdx(r)*dFdx(vWorld) + dFdy(r)*dFdy(vWorld); n = normalize(n + .15*sin(r*150.)*fadeDetail(r*24.)*away/max(length(away), 1e-9));   // 车床留下的一圈圈细纹
    `,
  });
  const set = Array.from({length: 26}, (_, i) => {
    const a = i * 2.4;
    const far = 0.42 + 0.36 * Math.sqrt(random());
    return {at: [Math.cos(a) * far, Math.sin(a) * far, -Math.sqrt(Math.max(0, 0.84 - far * far)) + 0.1 + 0.26 * random()] as V3, size: 0.1 + 0.13 * random(), speed: (i % 2 ? 1 : -1) * (0.7 + random())};
  });
  const rings = createSolids(stage, {geometry: new three.TorusGeometry(1, 0.03, 20, 160), count: 3, color: [0.95, 0.62, 0.26], metal: 1, roughness: 0.2});
  const body = shell(stage, [0.92, 0.6, 0.26],
    `vec4 g = homeNoise(1.3); rough = .24 + .3*g.g; albedo *= .75 + .4*g.r; float lat = atan(vLocal.y, vLocal.x)*1.9099, seam = stripe(lat + .02, .04); albedo *= 1. - .7*seam;`,
    `albedo = vec3(.006, .05, .062); metal = 0.; rough = .5; float lat = atan(vLocal.y, vLocal.x)*7.6394; float line = stripe(lat, .05); albedo = mix(albedo, vec3(.8, .5, .2), line); metal = line;`, 0.3, 1);
  const parts = [body, rim(stage, [0.95, 0.62, 0.26], 0.03, 0.2, 1), gears, rings];
  return {
    light: light([3, 2.6, 2.1], [0.05, 0.075, 0.085], [0.36, 0.31, 0.25]), parts,
    move(t) {
      set.forEach((one, i) => gears.place(i, one.at, [one.size, one.size, one.size], [0, 0, t * one.speed]));
      for (let i = 0; i < 3; i += 1) rings.place(i, HOLES[1]!, [0.25 + i * 0.045, 0.25 + i * 0.045, 0.25 + i * 0.045], [0.6 * Math.sin(t * 0.9 + i * 2), 0.6 * Math.cos(t * 0.8 + i * 2), 0]);
      gears.commit();
      rings.commit();
    },
  };
};

const geode: Build = (stage, random) => {
  const {three} = stage;
  const point = new three.LatheGeometry([[0.5, 0], [0.42, 0.72], [0, 1]].map(([x, y]) => new three.Vector2(x, y)), 6).toNonIndexed();
  point.computeVertexNormals();
  const crystals = createSolids(stage, {
    geometry: point, count: 620, color: [0.3, 0.1, 0.62], roughness: 0.12,
    surface: `float tip = vLocal.y, edge = pow(1. - abs(dot(n, normalize(cameraPosition - vWorld))), 2.);
      albedo = mix(vec3(.07, .015, .2), mix(vec3(.42, .14, .8), vec3(.85, .4, .75), vPick.x), tip);
      glow = albedo*(.25 + 1.1*edge)*tip; rough = .08 + .25*vPick.y;`,
  });
  for (let i = 0; i < 620; i += 1) {
    const {at, turn, depth} = inward(three, random, 0.99);
    const long = (0.1 + 0.36 * random() ** 2.2) * (depth < -0.8 ? 0.6 : 1);
    crystals.place(i, at, [long * 0.3, long, long * 0.3], turn);
  }
  const rock = 'vec4 g = homeNoise(.9), f = homeNoise(3.7); albedo *= .35 + 1.1*g.g*f.g + .25*f.b; n = homeBump(n, .9, .09); n = homeBump(n, 3.7, .012);';
  return {
    light: light([2.6, 2.4, 2.8], [0.05, 0.04, 0.09], [0.2, 0.14, 0.32]),
    parts: [shell(stage, [0.3, 0.29, 0.31], rock, 'albedo = vec3(.05, .015, .12);', 0.92), rim(stage, [0.3, 0.29, 0.31], 0.05, 0.92, 0, rock), crystals],
  };
};

const moss: Build = (stage, random) => {
  const {three} = stage;
  const [EDGE, COUNT] = [1800, 7000]; // 前面这些长在开口边上
  const blades = createSolids(stage, {
    geometry: new three.ConeGeometry(0.5, 1, 4, 3).translate(0, 0.5, 0), count: COUNT, color: [0.12, 0.32, 0.04], roughness: 0.8,
    surface: 'albedo = mix(vec3(.012, .05, .008), mix(vec3(.12, .34, .03), vec3(.42, .5, .06), vPick.x), vLocal.y); glow = albedo*.3*vLocal.y;',
  });
  for (let i = 0; i < COUNT; i += 1) {
    let {at, turn} = inward(three, random, 0.99);
    const long = 0.07 + 0.12 * random() ** 2;
    if (i < EDGE) {
      const a = random() * Math.PI * 2;
      const r = 0.7 + 0.05 * (random() - 0.5);
      at = [Math.cos(a) * r, Math.sin(a) * r, 0.7];
      turn = [0.5 + 1.2 * random(), 0, a - Math.PI / 2 + (random() - 0.5) * 1.4 + (i % 3 ? 0 : Math.PI)];
    }
    blades.place(i, at, [0.014, long, 0.014], turn);
  }
  const petals = new three.Shape(Array.from({length: 180}, (_, k) => {
    const a = (k / 180) * Math.PI * 2;
    const r = 0.36 + 0.64 * Math.abs(Math.cos(a * 6)) ** 0.55;
    return new three.Vector2(Math.cos(a) * r, Math.sin(a) * r);
  }));
  const flowers = createSolids(stage, {
    geometry: new three.ShapeGeometry(petals).rotateX(-Math.PI / 2), count: 90, color: [1, 1, 1], roughness: 0.7, thin: true,
    surface: `float r = length(vLocal.xz), eye = 1. - smoothstep(.25, .28, r); albedo = mix(mix(vec3(.52, .49, .42), vec3(.6, .32, .36), step(.6, vPick.x)), vec3(1., .5, .02), eye);
      albedo *= .55 + .45*smoothstep(.2, .7, r) + .3*eye; n = normalize(n + .5*eye*(vHome*0. + nHome) + .25*sin(atan(vLocal.z, vLocal.x)*12.)*(1. - eye)*vec3(0., 1., 0.)); glow = albedo*.06;`,
  });
  for (let i = 0; i < 90; i += 1) {
    const {at, turn} = inward(three, random, 0.84 + 0.06 * random());
    const wide = 0.03 + 0.05 * random();
    flowers.place(i, at, [wide, wide, wide], turn);
  }
  const skin = 'vec4 g = homeNoise(1.5), f = homeNoise(7.); albedo = mix(vec3(.03, .1, .012), vec3(.2, .34, .04), g.g*.6 + f.b*.5); n = homeBump(n, 7., .03);';
  return {light: light([3, 2.8, 2], [0.1, 0.14, 0.12], [0.24, 0.3, 0.13]), parts: [shell(stage, [0.1, 0.2, 0.03], skin, 'albedo = vec3(.02, .06, .01);', 0.95), rim(stage, [0.05, 0.12, 0.012], 0.03, 0.95), blades, flowers]};
};

const lacquer: Build = (stage, random) => {
  const {three} = stage;
  const [LINE, COUNT] = [1500, 2400]; // 前面排成线，后面散着当远处的灯
  const beads = createSolids(stage, {
    geometry: new three.SphereGeometry(1, 16, 12), count: COUNT, color: [1, 0.6, 0.2], roughness: 0.3, pick: i => [i / LINE, (i * 0.618) % 1, 0, 0],
    surface: 'float wave = pow(.5 + .5*sin(vPick.x*46. - uTime*4.), 6.); glow = vPick.x < .9997 ? vec3(1., .5, .13)*(.35 + 5.*wave) : vec3(1., .42, .12)*(.3 + 2.*vPick.y*vPick.y);',
  });
  for (let i = LINE; i < COUNT; i += 1) {
    const wide = 0.002 + 0.004 * random();
    beads.place(i, inward(three, random, 0.97).at, [wide, wide, wide]);
  }
  for (let i = 0; i < LINE; i += 1) {
    const u = i / LINE; // 五条从开口绕到最深处的螺旋
    const polar = 0.95 + 2.1 * ((i % 300) / 300);
    const a = Math.floor(u * 5) * 1.2566 + polar * 2.2;
    const r = 0.95;
    beads.place(i, [Math.sin(polar) * Math.cos(a) * r, Math.sin(polar) * Math.sin(a) * r, Math.cos(polar) * r], [0.009, 0.009, 0.009]);
  }
  const lines = 'float lat = atan(vLocal.y, vLocal.x)*3.8197 + vLocal.z*2.; float gold = stripe(lat, .06); albedo = mix(albedo, vec3(1., .62, .2), gold); metal = gold; rough = mix(.1, .25, gold);';
  return {
    light: light([2.6, 2.3, 2], [0.012, 0.01, 0.014], [0.1, 0.07, 0.06]),
    parts: [shell(stage, [0.012, 0.01, 0.012], lines, 'albedo = vec3(.02, .004, .006); rough = .16;', 0.1), rim(stage, [1, 0.66, 0.26], 0.022, 0.2, 1), beads],
  };
};

const porcelain: Build = stage => {
  const {three} = stage;
  const profile = Array.from({length: 9}, (_, i) => [[0.16 + i * 0.09, i * 0.075], [0.16 + i * 0.09, (i + 1) * 0.075]]).flat();
  const steps = createSolids(stage, { // 一圈圈台阶，像从上往下看的剧场
    geometry: new three.LatheGeometry([[0, 0], ...profile].map(([x, y]) => new three.Vector2(x, y)), 512).toNonIndexed().rotateX(Math.PI / 2),
    color: [0.9, 0.89, 0.87], roughness: 0.35, thin: true, surface: 'glow = albedo*vec3(.075, .07, .066);', // 白瓷透光，背光面不会死黑
  });
  steps.mesh.geometry.computeVertexNormals();
  steps.place(0, [0, 0, -0.62]);
  const seed = createSolids(stage, {geometry: new three.SphereGeometry(1, 48, 32), color: [0.16, 0.06, 0.025], roughness: 0.5, surface: 'albedo *= .6 + .9*homeNoise(6.).g; n = homeBump(n, 6., .01);'});
  const stem = new three.CatmullRomCurve3([[0, -0.1, 0], [0.012, -0.02, 0.01], [-0.012, 0.07, 0.015], [0, 0.13, 0.02]].map(p => new three.Vector3(...p)));
  const stalk = createSolids(stage, {geometry: new three.TubeGeometry(stem, 40, 0.0075, 12), color: [0.34, 0.6, 0.1], roughness: 0.4});
  const leaf = new three.PlaneGeometry(1, 1, 24, 16).translate(0.5, 0, 0);
  const p = leaf.getAttribute('position');
  for (let i = 0; i < p.count; i += 1) {
    const [x, y] = [p.getX(i), p.getY(i)];
    p.setXYZ(i, x, y * 0.9 * Math.sin(Math.PI * x ** 0.85) ** 1.25, 0.35 * x * (1 - x) + 0.5 * y * y);
  }
  leaf.computeVertexNormals();
  const leaves = createSolids(stage, {geometry: leaf, count: 2, color: [0.2, 0.52, 0.05], roughness: 0.35, thin: true, surface: 'float vein = 1. - smoothstep(0., .03, abs(vLocal.y)); albedo = mix(albedo*(.8 + .5*vLocal.x), vec3(.55, .8, .25), vein*.6); glow = albedo*.12;'});
  seed.place(0, [0, -0.12, -0.42], [0.055, 0.04, 0.045]);
  stalk.place(0, [0, 0, -0.42]);
  return {
    light: light([0.92, 0.87, 0.78], [0.1, 0.105, 0.12], [0.2, 0.195, 0.19]),
    parts: [shell(stage, [0.92, 0.91, 0.89], '', '', 0.25), rim(stage, [0.95, 0.94, 0.92], 0.03, 0.25), steps, seed, stalk, leaves],
    move(t) {
      const open = 0.3 + 0.7 * ease(6.4, 9, t); // 停下来的时候，两片叶子还在展开
      leaves.place(0, [0, 0.13, -0.4], [0.17, 0.17, 0.17], [0, -0.25, 1.4 - open * 1.02]);
      leaves.place(1, [0, 0.13, -0.4], [0.15, 0.15, 0.15], [0, Math.PI + 0.25, 1.4 - open * 0.9]);
      leaves.commit();
    },
  };
};

const WORLDS = [paper, brass, geode, moss, lacquer, porcelain];
type NestPath = Path & {nest: ReturnType<typeof createNest>};
const day = {...studio, bloom: 0.35, bloomFrom: 1.3, contrast: 1.14, exposure: 1, shadows: [0.94, 0.98, 1.08] as V3, highlights: [1.03, 1, 0.96] as V3, tone: 0};
const night = {...day, bloom: 0.7, bloomFrom: 0.9, contrast: 1.22};

export const world: World<NestPath> = {
  story: {
    title: '一层套一层', description: '一口气穿过五个小世界，停在一颗刚发芽的种子前。',
    beats: [{id: 'dive', seconds: 7, label: '往里钻'}, {id: 'rest', seconds: 2.6, label: '停在最里面'}],
    words: {}, narration: [],
    sound: {
      layers: [{kind: 'wind', from: ['dive', 0], to: ['dive', 1], gain: 0.5, follow: 1}, {kind: 'air', from: ['dive', 0.8], to: ['rest', 1], gain: 0.4}],
      hits: [0.12, 0.31, 0.49, 0.67, 0.86].map(at => ({kind: 'whoosh' as const, at: ['dive', at] as const, gain: 0.5})), sprinkles: [], pads: [{from: ['dive', 0.7], to: ['rest', 1], notes: [196, 294, 392], gain: 0.4}],
    },
  },
  look: cinema({grade: (_t, path) => {
    const layer = path.nest.depthAt(_t);
    return mixGrade(day, night, ease(3.3, 3.9, layer) * (1 - ease(4.2, 4.8, layer)));
  }}),
  createPath(timeline) {
    const {when} = timeline;
    const nest = createNest({
      size: 0.2, turn: 24, holes: HOLES,
      // 先冲，再几乎停住：最后两秒半只再走一点点
      depthAt: curve([0, 0.6, when('dive', 0.5), when('dive', 0.88), when('rest', 0.12), timeline.total], [-0.42, -0.3, 2.35, 4.6, 4.97, 5.03]),
      camera: t => ({eye: [0.1 * Math.sin(t * 0.8), 0.07 + 0.05 * Math.sin(t * 0.63), 0.86], look: [0, 0, 0], fov: 54}),
    });
    return {timeline, nest, cameraAt: (t, seenFrom) => ({...nest.cameraAt(t, seenFrom), near: 0.008, far: 60}), lightAt: () => light([4, 3.8, 3.5], [0.1, 0.1, 0.1], [0.3, 0.3, 0.3])};
  },
  build(stage) {
    const {three} = stage;
    const small = WORLDS.map((build, i) => { // 每层有自己的光色，离多远看都不变
      const air = createAir(three);
      const made = build({...stage, air}, seededRandom(stage.seed + i));
      const group = new three.Group();
      group.add(...made.parts.map(part => part.mesh));
      return {...made, air, group};
    });
    const parts = small.flatMap(one => one.parts);
    const shadow = createShadow(stage, parts.filter(part => !part.mesh.geometry.type.startsWith('Sphere')), {center: [0, 0, 0], reach: 1.3, size: 2560, soft: 0.02});
    shadow.cover(...parts);
    return {
      objects: [shadow.mesh, ...small.map(one => one.group)],
      update(path, t) {
        small.forEach((one, i) => {
          path.nest.place(t, one.group, i);
          one.air.update(one.light, t);
          one.move?.(t);
        });
        shadow.refresh();
      },
      dispose() { for (const part of [...parts, shadow]) part.dispose(); },
    };
  },
};
