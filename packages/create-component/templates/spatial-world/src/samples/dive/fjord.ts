/**
 * 一条峡湾：两边是石头崖壁，尽头半圆，挂着五道瀑布，高处积雪，缓坡上长着松树。一个单位一米，水面在 y = 0，海另外用 sea.ts。
 *
 *   const {land, falls, pines} = createFjord(stage);
 *   landAt(x, z)      这里的地面有多高，摆东西、查飞机撞不撞山都用它
 *   FALLS             每道瀑布落在水边哪一点，配水雾
 *
 * 山不花，靠三样：大块的山脊先扭一扭再叠细的，不排成一道道等宽的棱；崖上有一级一级的岩层，石头才有尺度；颜色只留三种，石头、草、雪，明暗交给光，不交给花纹。
 * 换成别的：海湾宽多少、弯不弯改 middle 和 shoreAt；雪线、草线改 surface 里 high 那几个数。
 */
import {ease, hex, mix, seededRandom, type V3} from '../../stage/maths';
import {createSolids, type Matter} from '../../stage/solids';
import type {Stage} from '../../stage/types';

const lattice = (() => { const random = seededRandom(77); return Array.from({length: 4096}, random); })();
const value = (x: number, y: number) => {
  const [i, j] = [Math.floor(x), Math.floor(y)], [u, v] = [ease(0, 1, x - i), ease(0, 1, y - j)];
  const at = (a: number, b: number) => lattice[(a & 63) * 64 + (b & 63)]!;
  return mix(mix(at(i, j), at(i + 1, j), u), mix(at(i, j + 1), at(i + 1, j + 1), u), v);
};
/** 山脊：一层比一层细，0 到 1。每一层都转个方向，格子才不会露出来；细的几层是圆的，不再是棱 */
const ridges = (x: number, y: number, layers = 6) => {
  let [sum, much, all, p, q] = [0, 0.5, 0, x, y];
  for (let k = 0; k < layers; k += 1) {
    const v = value(p + k * 7.3, q + k * 3.1), sharp = 1 - Math.abs(v * 2 - 1);
    sum += much * (k < 3 ? sharp * (2 - sharp) : 0.35 + 0.65 * v); all += much; much *= 0.44;
    [p, q] = [(p * 0.8 - q * 0.6) * 2.03, (p * 0.6 + q * 0.8) * 2.03];
  }
  return sum / all;
};
const HEAD = -210;
const middle = (z: number) => 34 * Math.sin((z - HEAD) / 170) * ease(HEAD, HEAD - 160, z);
/** 离水边多远，负数在水里 */
const shoreAt = (x: number, z: number) => (z > HEAD ? Math.hypot(x - middle(HEAD), z - HEAD) : Math.abs(x - middle(z))) - 110 - 46 * ease(-420, -760, z);
export const landAt = (x: number, z: number) => {
  const bend = 34 * (value(x / 88 + 9, z / 88 + 4) - 0.5), wild = ridges((x + bend) / 120 + 3, (z - bend) / 120 + 8);
  const chute = 1 - Math.abs(value((x + bend) / 52 + 21, (z + bend) / 52 + 2) * 2 - 1), e = shoreAt(x, z) - 40 + 66 * wild - 26 * ease(0.8, 1, chute);      // 一道道冲沟，崖壁才有凹凸
  if (e < 0) return Math.max(-16, e * 0.9);
  const cliff = 236 * (1 - Math.exp(-((e / 40) ** 1.25))) * (0.74 + 0.4 * wild);
  const side = ease(120, 330, Math.abs(x) + 0.55 * Math.max(0, z)) * ease(40, 170, e);            // 两边才有高峰，正中间留给飞机过
  const y = cliff + side * 330 * ridges((x + bend) / 360 + 1.7, (z + bend) / 360 + 5.2, 7) ** 1.7;
  // 岩层：陡一截、缓一截，层面不是水平的，稍微斜着
  const tilt = 26 * value(x / 170, z / 170) + 0.05 * z, step = ease(4, 30, y) * (1 - 0.6 * ease(200, 330, y));
  return y + step * (6 * Math.sin((y + tilt) * 0.135) + 0.8 * Math.sin((y + tilt * 1.4) * 0.43));
};

/** 瀑布：朝哪边（0 是正后方，90 是右边）、从多高掉下来、多宽 */
export const FALLS = ([[6, 226, 1], [-62, 205, 0.6], [58, 190, 0.7], [104, 170, 0.45], [-112, 180, 0.5]] as const).map(([degrees, top, wide]) => {
  const a = (degrees * Math.PI) / 180, way: V3 = [Math.sin(a), 0, Math.cos(a)];
  /** 顺着这个方向走多远，地面就有 y 那么高 */
  const wall = (y: number, x = 0) => { let r = 60; while (r < 340 && landAt(middle(HEAD) + way[0] * r + way[2] * x, HEAD + way[2] * r - way[0] * x) < y) r += 0.6; return r; };
  const foot = wall(-1);
  return {way, top, wide, wall, foot: [middle(HEAD) + way[0] * (foot - 5), -2, HEAD + way[2] * (foot - 5)] as V3};
});

export function createFjord(stage: Stage) {
  const {three} = stage, random = seededRandom(stage.seed);
  const put = (matter: Matter, spots: [at: V3, size?: V3, turn?: V3][] = [[[0, 0, 0]]]) => { const part = createSolids(stage, {...matter, count: spots.length}); spots.forEach((spot, i) => part.place(i, ...spot)); part.commit(); return part; };
  const shape = (position: number[], index: number[]) => {
    const geometry = new three.BufferGeometry();
    geometry.setAttribute('position', new three.Float32BufferAttribute(position, 3));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    return geometry;
  };

  // ---- 地面：崖壁那里格子密，越远越疏
  const lines = (start: number, low: number, high: number, step: number, grow: number) => {
    const [up, down] = [[start], [] as number[]];
    for (let [at, s] = [start, step]; at < high; s *= grow) up.push((at += s));
    for (let [at, s] = [start, step]; at > low; s *= grow) down.unshift((at -= s));
    return [...down, ...up];
  };
  const columns = [...lines(-126, -1500, -10, 2, 1.022), ...lines(126, 0, 1500, 2, 1.022)].filter((x, i, all) => !i || x > all[i - 1]! + 0.5);
  const rowsZ = lines(-112, -2100, 420, 1.7, 1.0135);
  const [ground, faces]: number[][] = [[], []];
  rowsZ.forEach((z, j) => columns.forEach((x, i) => {
    ground.push(x, landAt(x, z), z);
    if (i && j) { const k = j * columns.length + i; faces.push(k, k - columns.length, k - 1, k - 1, k - columns.length, k - columns.length - 1); }
  }));
  const land = put({
    geometry: shape(ground, faces), color: hex('#6b655c'), roughness: 0.95,
    surface: /* glsl */ `{
      vec3 slope = n; vec4 wide = noiseOn(vWorld*.0062, n), mid = noiseOn(vWorld*.031, n), fine = noiseOn(vWorld*.17, n);
      float high = vWorld.y + (wide.r - .5)*110. + (mid.r - .5)*30., seep = texture2D(uNoise, vec2((abs(n.x) > abs(n.z) ? vWorld.z : vWorld.x)*.012 + wide.g*.3, vWorld.y*.0021)).g;
      // 石头：灰里带一点暖，大块地换深浅；岩层只比旁边深一点
      albedo *= .74 + .4*wide.g + .1*(mid.g - .5) + .05*(fine.g - .5);
      albedo = mix(albedo, albedo*vec3(1.16, 1., .82), smoothstep(.42, .7, wide.b));
      float bed = vWorld.y*.052 + wide.r*2.4 + mid.g*.35; albedo *= 1. - .1*smoothstep(.2, .5, abs(fract(bed) - .5));
      albedo *= 1. - .32*smoothstep(.56, .8, seep)*(1. - smoothstep(.5, .75, slope.y));                                      // 崖上往下渗水的地方颜色深
      n = bumped(bumped(n, vWorld*vec3(.011, .018, .011), 3.4), vWorld*.09, .16);
      // 草：只长在缓的地方，暗橄榄色
      float green = smoothstep(.36, .56, slope.y + .3*(mid.g - .5) + .16*(fine.g - .5))*(1. - smoothstep(165., 235., high))*smoothstep(3., 10., vWorld.y);
      albedo = mix(albedo, mix(vec3(.035, .048, .016), vec3(.085, .092, .032), wide.g*.6 + fine.g*.4), green*.92);
      // 雪：高处平一点的地方，整片整片的
      float snow = smoothstep(.46, .6, slope.y + .22*smoothstep(250., 460., high) + .1*(mid.g - .5))*smoothstep(205., 285., high);
      albedo = mix(albedo, vec3(.46, .5, .58), snow); rough = mix(rough, .8, snow);
      n = normalize(mix(n, bumped(slope, vWorld*.03, .5), snow));
      albedo *= mix(.42, 1., smoothstep(.6, 4.5, vWorld.y + 1.6*(mid.r - .5)));                                              // 水边是湿的
    }`,
  });

  // ---- 瀑布：贴着崖壁挂下来，越往下越宽
  const [strips, order, flow]: number[][] = [[], [], []];
  for (const {way, top, wide, wall} of FALLS) {
    const [first, ROWS, COLS] = [strips.length / 3, 110, 18];
    const drape = Array.from({length: ROWS + 1}, (_, j) => wall(mix(top, -3, j / ROWS)));
    for (let j = ROWS - 1; j >= 0; j -= 1) drape[j] = Math.min(drape[j]!, drape[j + 1]! + 7);     // 遇到凸出来的石头就先离开崖壁，不折回去
    for (let j = 0; j <= ROWS; j += 1) for (let i = 0; i <= COLS; i += 1) {
      const [u, y] = [(i / COLS) * 2 - 1, mix(top, -3, j / ROWS)], half = mix(3.6, 11, (j / ROWS) ** 0.7) * wide;
      const r = Math.min(drape[j]!, wall(y, u * half)) - 1.6 - 2.4 * (1 - u * u) * wide;
      strips.push(middle(HEAD) + way[0] * r + way[2] * u * half, y, HEAD + way[2] * r - way[0] * u * half);
      flow.push(u, half, top);
      if (i && j) { const k = first + j * (COLS + 1) + i; order.push(k, k - COLS - 1, k - 1, k - 1, k - COLS - 1, k - COLS - 2); }
    }
  }
  const ribbon = shape(strips, order);
  ribbon.setAttribute('aFlow', new three.Float32BufferAttribute(flow, 3));
  const falls = put({
    geometry: ribbon, thin: true, color: hex('#dfe8ec'), roughness: 0.7,
    surface: /* glsl */ `{
      float across = vFlow.x*vFlow.y, drop = sqrt(max(vFlow.z - vLocal.y, 0.))*3.2 - uTime*7., own = vFlow.z*.37;
      float strand = texture2D(uNoise, vec2(across*.055 + own, drop*.045)).g*.6 + texture2D(uNoise, vec2(across*.16 + own, drop*.09)).b*.5;
      if (strand < .34 + .5*abs(vFlow.x*vFlow.x*vFlow.x)) discard;
      albedo *= .55 + .7*smoothstep(.4, .75, strand); glow = albedo*(uZenith*.6 + uHorizon*.12);
    }`,
  });

  // ---- 松树：坡缓的地方才长，成片成片的
  const tier: [number, number][] = [[0, 0], [0.03, 0], [0.03, 0.1], [0.2, 0.09], [0.11, 0.24], [0.175, 0.23], [0.095, 0.4], [0.145, 0.39], [0.07, 0.56], [0.105, 0.55], [0.04, 0.74], [0.06, 0.73], [0, 1]];
  const spots: [V3, V3, V3][] = [];
  for (let i = 0; spots.length < 3600 && i < 120000; i += 1) {
    const [x, z] = [(random() - 0.5) * 560, 60 - 860 * random()], y = landAt(x, z);
    if (y < 4 || y > 190 || value(x / 46, z / 46) < 0.42) continue;
    if (Math.hypot(landAt(x + 2, z) - y, landAt(x, z + 2) - y) > 2.6) continue;
    const tall = 5 + 7 * random() ** 1.5;
    spots.push([[x, y - 0.6, z], [tall * 0.8, tall, tall * 0.8], [0.05 * (random() - 0.5), i, 0.05 * (random() - 0.5)]]);
  }
  const pines = put({geometry: new three.LatheGeometry(tier.map(p => new three.Vector2(...p)), 11), color: hex('#263522'), roughness: 0.95, surface: 'albedo *= (.5 + .8*vPick.x)*(.5 + .7*vLocal.y); vec4 g = ownNoise(.5); albedo *= .6 + .8*g.b; n = ownBump(n, .5, .35);'}, spots);
  return {land, falls, pines};
}
