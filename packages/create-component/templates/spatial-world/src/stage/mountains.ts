/**
 * 一整片大山：从山脚的路边看得见坡，升到几千米看得见几十公里。一个单位一米。
 *
 *   const land = createMountains(stage, {size: 36000, height: (x, z) => valley(x, z) * ridges(x / 5200, z / 5200), snow: 2100, sunrise: 60});
 *   land.at(x, z)                    // 这里多高，摆路、树、房子、灯都用它
 *   land.dawn(elevation)             // 每帧写：照在山上的太阳算作升到几度，照得到哪里由它定；天上那个太阳仍照 lightAt。不写就都照 lightAt
 *
 * 天亮最好看的是那条明暗线：先点着山尖，再顺着坡一路往下爬，最后才扫过谷底。这里每一点都先算好“朝日出那边，山挡到几度”，
 * 太阳升过这个角度就照到，所以线的形状就是对面山的影子，不用画。sunrise 是日出在哪边，和 sunAt 的第二个数一样，太阳要一直从那边来。
 * 光、天色、远近的灰照 lightAt 和 air 走，air 里写上 thick（1500 左右）高处才透。山谷很深时，太阳真要升到三十度才照进谷底，戏等不了，就用 dawn 快一点放。
 */
import type * as THREE from 'three';
import {AIR_GLSL, DETAIL_GLSL} from './air';
import {clamp01, ease, mix, seededRandom, type V3} from './maths';
import type {Stage} from './types';

const lattice = (() => { const random = seededRandom(4099); return Float32Array.from({length: 65536}, random); })();
/** 平滑的噪声，0 到 1，还有往两个方向各有多陡 */
const slopes = (x: number, y: number): V3 => {
  const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j;
  const a = lattice[(i & 255) * 256 + (j & 255)]!, b = lattice[((i + 1) & 255) * 256 + (j & 255)]!, c = lattice[(i & 255) * 256 + ((j + 1) & 255)]!, d = lattice[((i + 1) & 255) * 256 + ((j + 1) & 255)]!;
  const p = u * u * u * (u * (u * 6 - 15) + 10), q = v * v * v * (v * (v * 6 - 15) + 10), k = a - b - c + d;
  return [a + (b - a) * p + (c - a) * q + k * p * q, 30 * u * u * (u * (u - 2) + 1) * (b - a + k * q), 30 * v * v * (v * (v - 2) + 1) * (c - a + k * p)];
};
/** 山的样子，0 到 1：大的几层是尖脊，细的几层只长在缓的地方，陡的地方光着，像被水冲过。x、z 里 1 大约是一座山那么宽 */
export function ridges(x: number, z: number, layers = 9) {
  const bend = slopes(x * 0.7 + 31, z * 0.7 + 17), bend2 = slopes(x * 0.7 + 5, z * 0.7 + 71);
  let p = x + 0.45 * (bend[0] - 0.5), q = z + 0.45 * (bend2[0] - 0.5), sum = 0, all = 0, much = 1, dx = 0, dz = 0, last = 1;
  for (let k = 0; k < layers; k += 1) {
    const [n, nx, nz] = slopes(p + k * 13.7, q + k * 5.3), side = n > 0.5 ? -2 : 2;
    dx += nx * side * much * 0.55; dz += nz * side * much * 0.55;
    const crest = 1 - Math.abs(2 * n - 1), one = k < 4 ? crest * (0.55 + 0.45 * crest) : n;
    sum += (much * one * mix(1, last, 0.6)) / (1 + 0.55 * (dx * dx + dz * dz)); all += much;
    last = Math.min(1, one * 1.5); much *= 0.5;
    [p, q] = [(p * 0.8 - q * 0.6) * 2.02, (p * 0.6 + q * 0.8) * 2.02];
  }
  return (sum / all) * 1.7;
}

export type Mountains = ReturnType<typeof createMountains>;
export function createMountains(stage: Stage, input: {
  /** 一边多长，中心在原点 */ size: number;
  /** (x, z) 那里多高，米。用上面的 ridges 拼 */ height(x: number, z: number): number;
  /** 多高以上积雪 */ snow: number;
  /** 日出在正前方往右偏多少度 */ sunrise: number;
  /** 水冲过几遍：0 是没冲过，1 是一道道沟 */ worn?: number;
  /** 最陡多陡，1 是四十五度 */ steep?: number;
  /** 原点四周多少米照 height 原样，不冲不塌：有人、有房子、要贴着地拍的地方 */ keep?: number;
  /** 石头、谷底、雪的颜色，线性 */ rock?: V3; meadow?: V3; white?: V3;
  /** 图有多细，一边几格 */ cells?: number;
}) {
  const {three, air, noise, slope} = stage, {size, cells = 1024, worn = 1} = input, step = size / cells;
  const map = new Float32Array(cells * cells), spot = (i: number) => (i + 0.5) * step - size / 2;
  for (let j = 0; j < cells; j += 1) for (let i = 0; i < cells; i += 1) map[j * cells + i] = input.height(spot(i), spot(j));
  /** 图上的高度，格子之间补平 */
  const read = (from: Float32Array, x: number, z: number) => {
    const u = Math.min(cells - 1.001, Math.max(0, (x + size / 2) / step - 0.5)), v = Math.min(cells - 1.001, Math.max(0, (z + size / 2) / step - 0.5));
    const i = u | 0, j = v | 0, a = u - i, b = v - j, k = j * cells + i;
    return (from[k]! * (1 - a) + from[k + 1]! * a) * (1 - b) + (from[k + cells]! * (1 - a) + from[k + cells + 1]! * a) * b;
  };

  // ---- 水冲：一滴滴水顺坡往下走，陡处带走土，缓处放下
  const random = seededRandom(stage.seed + 41);
  for (let drop = 0; drop < worn * cells * cells * 0.16; drop += 1) {
    let x = 1 + random() * (cells - 3), y = 1 + random() * (cells - 3), wx = 0, wy = 0, load = 0, speed = 1;
    for (let life = 0; life < 34; life += 1) {
      const i = x | 0, j = y | 0, a = x - i, b = y - j, k = j * cells + i;
      const h0 = map[k]!, h1 = map[k + 1]!, h2 = map[k + cells]!, h3 = map[k + cells + 1]!;
      wx = wx * 0.3 - ((h1 - h0) * (1 - b) + (h3 - h2) * b) * 0.7; wy = wy * 0.3 - ((h2 - h0) * (1 - a) + (h3 - h1) * a) * 0.7;
      const long = Math.hypot(wx, wy); if (long < 1e-4) break;
      wx /= long; wy /= long; x += wx; y += wy;
      if (x < 1 || y < 1 || x > cells - 3 || y > cells - 3) break;
      const here = h0 * (1 - a) * (1 - b) + h1 * a * (1 - b) + h2 * (1 - a) * b + h3 * a * b, n = (y | 0) * cells + (x | 0), c = x - (x | 0), d = y - (y | 0);
      const next = map[n]! * (1 - c) * (1 - d) + map[n + 1]! * c * (1 - d) + map[n + cells]! * (1 - c) * d + map[n + cells + 1]! * c * d, fall = here - next;
      const room = Math.max(fall, 0.3) * speed * 1.6 * (1 - life / 34);
      const move = fall < 0 ? Math.min(load, -fall) : load > room ? (load - room) * 0.25 : -Math.min((room - load) * 0.22, fall * 0.5);
      load -= move;
      map[k]! += move * (1 - a) * (1 - b); map[k + 1]! += move * a * (1 - b); map[k + cells]! += move * (1 - a) * b; map[k + cells + 1]! += move * a * b;
      speed = Math.min(4, Math.sqrt(Math.max(0.1, speed * speed + fall * 0.02)));
    }
  }

  // ---- 太陡就往下塌：真的山很少陡过五十度
  const steepest = step * (input.steep ?? 1.25);
  for (let round = 0; round < 16; round += 1) for (let n = cells + 1; n < map.length - cells - 1; n += 1) {
    const k = round & 1 ? map.length - n : n; let low = k, most = 0;
    for (const to of [k - 1, k + 1, k - cells, k + cells]) { const fall = map[k]! - map[to]!; if (fall > most) { most = fall; low = to; } }
    if (most > steepest) { const move = (most - steepest) * 0.42; map[k]! -= move; map[low]! += move; }
  }

  if (input.keep) for (let j = 0; j < cells; j += 1) for (let i = 0; i < cells; i += 1) { const far = Math.hypot(spot(i), spot(j)) / input.keep; if (far < 2) map[j * cells + i] = mix(input.height(spot(i), spot(j)), map[j * cells + i]!, ease(1, 2, far)); }

  // ---- 每一点：朝哪边斜、山挡到几度（存正切）、多凹
  const turn = (input.sunrise * Math.PI) / 180, sx = Math.sin(turn), sz = -Math.cos(turn);
  const blur = (from: Float32Array, r: number) => {   // 横着竖着各平均一遍
    const out = new Float32Array(from.length), mid = new Float32Array(from.length);
    for (const [a, b, across, along] of [[from, mid, 1, cells], [mid, out, cells, 1]] as const) for (let j = 0; j < cells; j += 1) {
      let sum = 0; for (let i = -r; i <= r; i += 1) sum += a[j * along + Math.min(cells - 1, Math.max(0, i)) * across]!;
      for (let i = 0; i < cells; i += 1) { b[j * along + i * across] = sum / (2 * r + 1); sum += a[j * along + Math.min(cells - 1, i + r + 1) * across]! - a[j * along + Math.max(0, i - r) * across]!; }
    }
    return out;
  };
  const wide = blur(blur(map, 14), 14), close = blur(map, 3), data = new Uint16Array(cells * cells * 4), half = three.DataUtils.toHalfFloat;
  for (let j = 0; j < cells; j += 1) for (let i = 0; i < cells; i += 1) {
    const k = j * cells + i, h = map[k]!, x = spot(i), z = spot(j);
    let wall = -0.2;
    for (let far = step * 1.5; far < size * 0.7; far *= 1.17) { const px = x + sx * far, pz = z + sz * far; if (Math.abs(px) > size / 2 || Math.abs(pz) > size / 2) break; wall = Math.max(wall, (read(map, px, pz) - h - (far * far) / 1.3e7) / far); }
    const dx = (map[j * cells + Math.min(cells - 1, i + 1)]! - map[j * cells + Math.max(0, i - 1)]!) / (2 * step), dz = (map[Math.min(cells - 1, j + 1) * cells + i]! - map[Math.max(0, j - 1) * cells + i]!) / (2 * step);
    const open = clamp01(0.72 + (h - wide[k]!) / (step * 26)) * clamp01(0.86 + (h - close[k]!) / (step * 1.6));
    data[k * 4] = half(dx); data[k * 4 + 1] = half(dz); data[k * 4 + 2] = half(wall); data[k * 4 + 3] = half(open);
  }
  const facts = new three.DataTexture(data, cells, cells, three.RGBAFormat, three.HalfFloatType);
  facts.magFilter = three.LinearFilter; facts.minFilter = three.LinearMipmapLinearFilter; facts.generateMipmaps = true; facts.anisotropy = 8; facts.needsUpdate = true;

  // ---- 一张网，中间密、四边疏
  const LINES = 720, bend = 3, reach = (u: number) => ((size / 2) * Math.sinh(bend * u)) / Math.sinh(bend), position = new Float32Array((LINES + 1) ** 2 * 3), index = new Uint32Array(LINES * LINES * 6);
  let n = 0;
  for (let j = 0; j <= LINES; j += 1) for (let i = 0; i <= LINES; i += 1) {
    const x = reach((i / LINES) * 2 - 1), z = reach((j / LINES) * 2 - 1), k = j * (LINES + 1) + i;
    position.set([x, read(map, x, z), z], k * 3);
    if (i < LINES && j < LINES) { index.set([k, k + LINES + 1, k + 1, k + 1, k + LINES + 1, k + LINES + 2], n); n += 6; }
  }
  const geometry = new three.BufferGeometry();
  geometry.setAttribute('position', new three.BufferAttribute(position, 3));
  geometry.setIndex(new three.BufferAttribute(index, 1));
  const color = (c: V3) => ({value: new three.Vector3(...c)});
  const uniforms = {...air.uniforms, uNoise: {value: noise}, uSlope: {value: slope}, uFacts: {value: facts}, uSize: {value: size}, uSnow: {value: input.snow}, uDawn: {value: -9},
    uRock: color(input.rock ?? [0.098, 0.088, 0.083]), uMeadow: color(input.meadow ?? [0.05, 0.05, 0.026]), uWhite: color(input.white ?? [0.74, 0.79, 0.88])};
  const material = new three.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `varying vec3 vWorld; void main(){ vec4 p = modelMatrix*vec4(position, 1.); vWorld = p.xyz; gl_Position = projectionMatrix*viewMatrix*p; }`,
    fragmentShader: /* glsl */ `
      ${AIR_GLSL} ${DETAIL_GLSL}
      uniform sampler2D uNoise, uSlope, uFacts; uniform float uSize, uSnow, uDawn; uniform vec3 uRock, uMeadow, uWhite; varying vec3 vWorld;
      // 从上面、侧面、正面各贴一遍，按坡朝哪边掺：只从上面贴，陡壁上会拉出一道道竖丝
      vec4 around(vec3 p, vec3 w){ return texture2D(uNoise, p.xz)*w.y + texture2D(uNoise, p.zy + .3)*w.x + texture2D(uNoise, p.xy + .6)*w.z; }
      vec3 bumps(vec3 p, vec3 w){ vec2 a = texture2D(uSlope, p.xz).xy - .5, b = texture2D(uSlope, p.zy + .3).xy - .5, c = texture2D(uSlope, p.xy + .6).xy - .5; return vec3(a.x, 0., a.y)*w.y + vec3(0., b.y, b.x)*w.x + vec3(c.x, c.y, 0.)*w.z; }
      void main(){
        vec4 facts = texture2D(uFacts, vWorld.xz/uSize + .5);
        vec3 flat_ = normalize(vec3(-facts.x, 1., -facts.y)), w = pow(abs(flat_), vec3(3.)); w /= w.x + w.y + w.z;
        vec4 wide = texture2D(uNoise, vWorld.xz/5200.), mid = around(vWorld/1100. + .37, w), fine = around(vWorld/260. + .11, w);
        // 图里没有的细坎：陡的地方多，雪面上少
        vec3 more = bumps(vWorld/1700., w)*1.3 + bumps(vWorld/560. + .5, w)*1.5 + bumps(vWorld/190. + .2, w)*1.2;
        float steep = length(facts.xy), high = vWorld.y + (wide.r - .5)*620. + (mid.g - .5)*260.;
        // 雪落在高处平一点的地方，陡壁露出石头；越高越盖得满
        float up = smoothstep(uSnow - 260., uSnow + 900., high), snow = smoothstep(uSnow - 200., uSnow + 160., high)*smoothstep(1.55 + .9*up, .75 + .75*up, steep + .5*(mid.b - .5) + .5*(fine.g - .5));
        vec3 n = normalize(flat_ - more*mix(1., .62, snow)*min(.2 + steep*.8, 1.));
        vec3 albedo = uRock*(.55 + .75*mid.g + .35*(fine.b - .5))*mix(vec3(1.), vec3(1.2, .98, .78), wide.g);
        albedo *= 1. - .22*smoothstep(.1, .5, abs(fract(vWorld.y/210. + wide.g*2.2 + mid.r*.5) - .5))*smoothstep(.5, 1.2, steep);   // 陡壁上一层一层的石头
        float green = smoothstep(.85, .4, steep + .4*(mid.g - .5))*smoothstep(uSnow*.75, uSnow*.3, high);
        albedo = mix(albedo, uMeadow*(.3 + 1.*mid.r*wide.b + .75*fine.g)*mix(vec3(1.), vec3(1.35, 1.05, .8), smoothstep(.45, .7, mid.b)), green);
        albedo = mix(albedo, uWhite, snow);
        // 照不照得到：太阳升过这一点的“墙”没有。太阳有大小，边是软的
        float sunUp = uDawn > -8. ? uDawn : uSun.y/max(length(uSun.xz), .05), lit = smoothstep(-.012, .02, sunUp - facts.z);
        vec3 toSun = uDawn > -8. ? normalize(vec3(normalize(uSun.xz), max(sunUp, .03)*.75).xzy) : uSun;
        float open = facts.w, bright = dot(n, toSun);
        vec3 light = uSunColor*max(bright, 0.)*lit;
        light += uSunColor*.1*snow*lit*max(.4 + bright, 0.);                                            // 雪里透出来的一点
        light += skyOn(n)*open*.62;
        light += uSunColor*vec3(1., .86, .74)*.05*smoothstep(0., .5, sunUp)*(1. - lit*.5)*open;          // 对面亮起来的坡映过来的
        gl_FragColor = vec4(throughAir(albedo*light, cameraPosition, vWorld), 1.);
      }`,
  });
  const mesh = new three.Mesh(geometry, material);
  mesh.frustumCulled = false;
  return {
    mesh,
    /** (x, z) 那里多高，米 */
    at: (x: number, z: number) => read(map, x, z),
    /** 太阳算作升到几度 */
    dawn(elevation: number) { uniforms.uDawn.value = Math.tan((elevation * Math.PI) / 180); },
    dispose() { geometry.dispose(); material.dispose(); facts.dispose(); },
  };
}
/** 山谷：离谷底中线 away 米的地方，山占几成。floor 是谷底半宽，rise 是多远长到头 */
export const valley = (away: number, floor: number, rise: number) => ease(floor * 0.55, floor + rise, away) ** 1.25;
