/**
 * 没挑材质的东西，默认该有的底子。createSolids 只给了颜色、surface 里也没取过花纹时，自动垫上这一层：
 * 颜色有轻微的深浅，反光粗细不匀，近看有细颗粒和小坑；凸出来的棱倒一点圆、磨得亮一点，凹进去的角暗一点。
 * 要干干净净的（玻璃、抛光、纸面设计）写 detail: 0。
 */
import type * as THREE from 'three';
import {seededRandom} from './maths';

const FAR = 1e6;
type P = [number, number, number];
const less = (a: P, b: P): P => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], cross = (a: P, b: P): P => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a: P, b: P) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], unit = (a: P): P => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/**
 * 找出几何体的棱，记下每个顶点离最近几条棱多远：aEdge 是往外凸的，最多四条；aNook 是凹进去的那条。在三角面里线性地变，画的时候一插值就是准的。
 * 几何体共用顶点（盒子、圆柱）时，一个平面上的棱不超过四条就都记，多了只记最近的一条。面太多的不找，圆滑的东西本来也没有棱
 */
export function findEdges(three: typeof THREE, geometry: THREE.BufferGeometry, size: number) {
  const at = geometry.getAttribute('position'), normal = geometry.getAttribute('normal'), index = geometry.getIndex(), corners = index ? index.count : at?.count ?? 0, many = corners / 3;
  if (!at || !normal || geometry.getAttribute('aEdge') || many < 2 || many > 40000 || many % 1) return;
  const spot = (i: number) => (index ? index.getX(i) : i), read = (one: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, i: number): P => [one.getX(i), one.getY(i), one.getZ(i)];
  // 位置一样的点当成一个
  const cell = size * 2e-4, seen = new Map<string, number>(), same = Int32Array.from({length: at.count}, (_, i) => { const key = `${Math.round(at.getX(i) / cell)},${Math.round(at.getY(i) / cell)},${Math.round(at.getZ(i) / cell)}`, had = seen.get(key); if (had !== undefined) return had; seen.set(key, seen.size); return seen.size - 1; });
  const face: P[] = [], sides = new Map<number, {tri: number; a: number; b: number}[]>();
  for (let t = 0; t < many; t += 1) {
    const [a, b, c] = [spot(t * 3), spot(t * 3 + 1), spot(t * 3 + 2)], [p, q, r] = [read(at, a), read(at, b), read(at, c)]; face.push(unit(cross(less(q, p), less(r, p))));
    for (const [u, v] of [[a, b], [b, c], [c, a]] as const) { const [m, n] = [Math.min(same[u]!, same[v]!), Math.max(same[u]!, same[v]!)]; if (m === n) continue; const key = m * seen.size + n, list = sides.get(key); if (list) list.push({tri: t, a: u, b: v}); else sides.set(key, [{tri: t, a: u, b: v}]); }
  }
  type Edge = {on: P; along: P; long: number; out: boolean; tris: [number, number]};
  const edges: Edge[] = [], around = new Map<number, Edge[]>();
  for (const pair of sides.values()) {
    if (pair.length !== 2) continue;
    const [one, two] = pair as [typeof pair[0], typeof pair[0]], [n1, n2] = [face[one.tri]!, face[two.tri]!];
    if (dot(n1, n2) > 0.93) continue;                                                       // 折得不到二十度，算平的
    const near = same[one.a] === same[two.a] ? two.a : two.b; if (dot(unit(read(normal, one.a)), unit(read(normal, near))) > 0.97) continue;   // 明暗是连着的，本来就画成圆的
    const on = read(at, one.a), far = [0, 1, 2].map(k => spot(two.tri * 3 + k)).find(k => same[k] !== same[one.a] && same[k] !== same[one.b]); if (far === undefined) continue;
    const edge: Edge = {on, along: unit(less(read(at, one.b), on)), long: Math.hypot(...less(read(at, one.b), on)), out: dot(n1, less(read(at, far), on)) < 0, tris: [one.tri, two.tri]};
    edges.push(edge); for (const k of [same[one.a]!, same[one.b]!]) { const list = around.get(k); if (list) list.push(edge); else around.set(k, [edge]); }
  }
  if (!edges.length) return;
  /** 这个三角面用得上的棱：自己的边，和顶点上挨着的、躺在同一个平面里的 */
  const mine = (t: number) => { const n = face[t]!, out: {edge: Edge; inward: P}[] = [], mid = [0, 1, 2].map(k => read(at, spot(t * 3 + k))).reduce<P>((s, p) => [s[0] + p[0] / 3, s[1] + p[1] / 3, s[2] + p[2] / 3], [0, 0, 0]);
    for (const k of [0, 1, 2]) for (const edge of around.get(same[spot(t * 3 + k)]!) ?? []) {
      if (Math.abs(dot(edge.along, n)) > 0.02 || !edge.tris.some(one => dot(face[one]!, n) > 0.999)) continue;
      let inward = unit(cross(n, edge.along)); if (dot(inward, less(mid, edge.on)) < 0) inward = [-inward[0], -inward[1], -inward[2]];
      if (!out.some(had => dot(had.inward, inward) > 0.999 && Math.abs(dot(less(had.edge.on, edge.on), inward)) < cell * 4 && had.edge.out === edge.out)) out.push({edge, inward});
    }
    return out; };
  const edge = new Float32Array(at.count * 4).fill(FAR), nook = new Float32Array(at.count).fill(FAR), off = (i: number, {edge: one, inward}: ReturnType<typeof mine>[0]) => Math.max(0, dot(less(read(at, i), one.on), inward));
  if (!index) for (let t = 0; t < many; t += 1) {
    const all = mine(t), [p, q, r] = [t * 3, t * 3 + 1, t * 3 + 2] as const, close = (one: typeof all[0]) => Math.min(off(p, one), off(q, one), off(r, one)) * 9 + off(p, one) + off(q, one) + off(r, one);
    all.filter(one => one.edge.out).sort((a, b) => close(a) - close(b)).slice(0, 4).forEach((one, k) => { for (const i of [p, q, r]) edge[i * 4 + k] = off(i, one); });
    const [deep] = all.filter(one => !one.edge.out).sort((a, b) => close(a) - close(b)); if (deep) for (const i of [p, q, r]) nook[i] = off(i, deep);
  } else {
    // 共用顶点的，把连着的平面归成一片一片
    const group = Int32Array.from({length: at.count}, (_, i) => i), root = (i: number): number => { while (group[i] !== i) { group[i] = group[group[i]!]!; i = group[i]!; } return i; }, flat = new Map<number, {lines: ReturnType<typeof mine>; plane: P; even: boolean}>();
    for (let t = 0; t < many; t += 1) { const [a, b, c] = [root(spot(t * 3)), root(spot(t * 3 + 1)), root(spot(t * 3 + 2))]; group[b] = a; group[root(c)] = a; }
    for (let t = 0; t < many; t += 1) {
      const key = root(spot(t * 3)), had = flat.get(key) ?? {lines: [], plane: face[t]!, even: true}; flat.set(key, had); if (dot(had.plane, face[t]!) < 0.9995) had.even = false;
      for (const one of mine(t)) if (!had.lines.some(old => dot(old.inward, one.inward) > 0.999 && Math.abs(dot(less(old.edge.on, one.edge.on), one.inward)) < cell * 4 && old.edge.out === one.edge.out)) had.lines.push(one);
    }
    /** 弯的面量到那一小段棱，不量它的延长线：不然叶尖的一道折边会在整片叶子上划出一条锯齿线 */
    const from = (i: number, {edge: {on, along, long}}: ReturnType<typeof mine>[0]) => { const d = less(read(at, i), on), k = Math.max(0, Math.min(long, dot(d, along))); return Math.hypot(d[0] - along[0] * k, d[1] - along[1] * k, d[2] - along[2] * k); };
    for (let i = 0; i < at.count; i += 1) {
      const {lines, even} = flat.get(root(i)) ?? {lines: [], even: false}, outer = lines.filter(one => one.edge.out), inner = lines.filter(one => !one.edge.out);
      if (even && outer.length <= 4) outer.forEach((one, k) => { edge[i * 4 + k] = off(i, one); }); else for (const one of outer) edge[i * 4] = Math.min(edge[i * 4]!, even ? off(i, one) : from(i, one));
      for (const one of inner) nook[i] = Math.min(nook[i]!, even ? off(i, one) : from(i, one));
    }
  }
  geometry.setAttribute('aEdge', new three.BufferAttribute(edge, 4)); if (nook.some(v => v < FAR)) geometry.setAttribute('aNook', new three.BufferAttribute(nook, 1));
}

/**
 * 圆滑的东西没有棱，但有凸有凹：石头的角、碗口、把手和身子接上的地方。记下每个顶点弯得多厉害：aBend 是正的往外凸，负的往里凹，1 是和它一样大的球那么弯。
 * 凸处磨得亮一点，凹处积灰暗一点。面太多的不算
 */
export function findBends(three: typeof THREE, geometry: THREE.BufferGeometry, size: number) {
  const at = geometry.getAttribute('position'), normal = geometry.getAttribute('normal'), index = geometry.getIndex(), corners = index ? index.count : at?.count ?? 0;
  if (!at || !normal || geometry.getAttribute('aBend') || corners < 90 || corners > 120000) return;
  const spot = (i: number) => (index ? index.getX(i) : i), cell = size * 2e-4, seen = new Map<string, number>(), same = Int32Array.from({length: at.count}, (_, i) => { const key = `${Math.round(at.getX(i) / cell)},${Math.round(at.getY(i) / cell)},${Math.round(at.getZ(i) / cell)}`, had = seen.get(key); if (had !== undefined) return had; seen.set(key, i); return i; });
  const sum = new Float32Array(at.count), times = new Float32Array(at.count), sharp = new Uint8Array(at.count);
  for (let i = 0; i < at.count; i += 1) { const j = same[i]!; if (normal.getX(i) * normal.getX(j) + normal.getY(i) * normal.getY(j) + normal.getZ(i) * normal.getZ(j) < 0.9) sharp[j] = 1; }   // 折角归 findEdges 管
  for (let c = 0; c < corners; c += 1) {
    const i = same[spot(c)]!, j = same[spot(c - (c % 3) + ((c + 1) % 3))]!; if (i === j) continue;
    const [x, y, z] = [at.getX(j) - at.getX(i), at.getY(j) - at.getY(i), at.getZ(j) - at.getZ(i)], far = x * x + y * y + z * z;
    sum[i]! -= (normal.getX(i) * x + normal.getY(i) * y + normal.getZ(i) * z) / far; times[i]! += 1; sum[j]! += (normal.getX(j) * x + normal.getY(j) * y + normal.getZ(j) * z) / far; times[j]! += 1;
  }
  const bend = Float32Array.from({length: at.count}, (_, i) => { const j = same[i]!; return sharp[j] ? 0 : Math.max(-12, Math.min(12, (sum[j]! / Math.max(1, times[j]!)) * size)); });
  if (bend.some(v => Math.abs(v) > 2)) geometry.setAttribute('aBend', new three.BufferAttribute(bend, 1));
}

/** 一张颗粒贴图铺出去，往细里一层比一层密几倍 */
const FINER = 9, SIZE = 512;
/**
 * 颗粒：512 见方，能接着铺。rg 是往两边各有多陡，b 是高低，a 是深浅，都以正中为零。
 * 只留细的成分，铺得再密、拉得再远也看不出一块块重复。两种脾气：
 *   hard  石头、土、木头、布：一粒粒带棱面的砂、边缘利落的小坑，偶尔有很暗、很亮的一粒
 *   不写  橡胶、塑料、漆面：只有针眼大的孔和细划痕，没有脏斑
 */
export function createGrainTexture(three: typeof THREE, seed: number, hard: boolean) {
  const random = seededRandom(seed + (hard ? 91 : 17)), many = SIZE * SIZE, wrap = (v: number) => ((v % SIZE) + SIZE) % SIZE;
  /** 平均挪到 0，起伏的平均大小归成 1 */
  const even = (one: Float32Array) => { let mean = 0, wide = 0; for (const v of one) mean += v; mean /= many; for (const v of one) wide += (v - mean) ** 2; wide = Math.sqrt(wide / many) || 1; for (let i = 0; i < many; i += 1) one[i] = (one[i]! - mean) / wide; return one; };
  /** 一层无缝的梯度噪声，cells 是一张里几格。比在格点上取值再抹平的自然，不露格子 */
  const soft = (cells: number) => {
    const xs = new Float32Array(cells * cells), ys = new Float32Array(cells * cells), out = new Float32Array(many), smooth = (v: number) => v * v * v * (v * (v * 6 - 15) + 10); for (let k = 0; k < xs.length; k += 1) { const a = random() * 6.2832; xs[k] = Math.cos(a); ys[k] = Math.sin(a); }
    for (let y = 0; y < SIZE; y += 1) { const fy = (y / SIZE) * cells, j = Math.floor(fy), v = fy - j, b = smooth(v), j2 = (j + 1) % cells; for (let x = 0; x < SIZE; x += 1) {
      const fx = (x / SIZE) * cells, i = Math.floor(fx), u = fx - i, a = smooth(u), i2 = (i + 1) % cells, p = j * cells + i, q = j * cells + i2, r = j2 * cells + i, s = j2 * cells + i2;
      const top = (xs[p]! * u + ys[p]! * v) * (1 - a) + (xs[q]! * (u - 1) + ys[q]! * v) * a, low = (xs[r]! * u + ys[r]! * (v - 1)) * (1 - a) + (xs[s]! * (u - 1) + ys[s]! * (v - 1)) * a; out[y * SIZE + x] = top * (1 - b) + low * b;
    } }
    return even(out);
  };
  const high = new Float32Array(many), tone = new Float32Array(many), add = (to: Float32Array, one: Float32Array, k: number) => { for (let i = 0; i < many; i += 1) to[i]! += one[i]! * k; };
  /** 一粒粒的砂：每粒自己一个高度、自己歪向一边，粒和粒之间断开；每粒深浅不同，二十粒里有一粒特别暗，三十粒里有一粒特别亮 */
  const sand = (cells: number, much: number, shade: number) => {
    const dots = Float32Array.from({length: cells * cells * 6}, () => random());
    for (let y = 0; y < SIZE; y += 1) for (let x = 0; x < SIZE; x += 1) {
      const fx = (x / SIZE) * cells, fy = (y / SIZE) * cells, ix = Math.floor(fx), iy = Math.floor(fy); let least = 9, second = 9, mine = 0, ox = 0, oy = 0;
      for (let j = -1; j <= 1; j += 1) for (let i = -1; i <= 1; i += 1) { const k = ((iy + j + cells) % cells * cells + (ix + i + cells) % cells) * 6, dx = ix + i + dots[k]! - fx, dy = iy + j + dots[k + 1]! - fy, d = dx * dx + dy * dy; if (d < least) { second = least; least = d; mine = k; ox = dx; oy = dy; } else if (d < second) second = d; }
      const edge = Math.min(1, (Math.sqrt(second) - Math.sqrt(least)) / 0.3), n = y * SIZE + x, luck = dots[mine + 5]!;
      high[n]! += much * edge * (0.6 + 0.9 * dots[mine + 2]! + (ox * (dots[mine + 3]! - 0.5) + oy * (dots[mine + 4]! - 0.5)) * 2.6); tone[n]! += shade * (dots[mine + 2]! - 0.5 + (luck < 0.05 ? -2.2 : luck > 0.967 ? 2.2 : 0) * edge);
    }
  };
  /** 小坑：边缘利落，形状不圆，大的少小的多 */
  const pits = (count: number, least: number, most: number, deep: number, dark: number) => { for (let k = 0; k < count; k += 1) {
    const x = random() * SIZE, y = random() * SIZE, r = least + (most - least) * random() ** 3.2, d = deep * (0.5 + 0.8 * random()), a = random() * 6.28, far = Math.ceil(r * 2.4), c = Math.cos(a), s = Math.sin(a), long = 1 + 0.9 * random();
    for (let j = -far; j <= far; j += 1) for (let i = -far; i <= far; i += 1) { const u = (c * i + s * j) / long, v = c * j - s * i, turn = Math.atan2(v, u), rim = Math.hypot(u, v) / (r * (1 + 0.18 * Math.sin(turn * 3 + k) + 0.12 * Math.sin(turn * 5 + k * 2))); if (rim > 1.3) continue; const n = wrap(Math.floor(y) + j) * SIZE + wrap(Math.floor(x) + i), inside = Math.max(0, Math.min(1, (1.1 - rim) / 0.4)); high[n]! += d * (0.14 * (rim > 0.95 ? 1 : 0) - inside); tone[n]! -= dark * inside; }
  } };
  /** 细划痕：长短不一，几乎是直的 */
  const scratch = (long: number, deep: number) => { let [x, y, turn] = [random() * SIZE, random() * SIZE, random() * 6.283]; const bend = (random() - 0.5) * 0.01; for (let s = 0; s < long; s += 1) { x += Math.cos(turn) * 0.8; y += Math.sin(turn) * 0.8; turn += bend; const n = wrap(Math.round(y)) * SIZE + wrap(Math.round(x)); high[n] = Math.min(high[n]!, high[n]! * 0.4 - deep * Math.min(1, 6 * Math.sin((s / long) * Math.PI))); } };
  if (hard) {
    add(high, soft(13), 0.5); add(high, soft(31), 0.4); add(high, soft(77), 0.32); add(tone, soft(19), 0.26); add(tone, soft(47), 0.34); add(tone, soft(118), 0.4);
    sand(60, 0.5, 0.34); sand(139, 0.4, 0.5); pits(290, 1, 4.6, 1.7, 0.75);
  } else {
    add(high, soft(14), 0.35); add(high, soft(47), 0.22); add(high, soft(150), 0.3); add(tone, soft(16), 0.7); add(tone, soft(60), 0.5);
    pits(520, 0.9, 3.4, 2.4, 0); for (let k = 0; k < 70; k += 1) scratch(40 + 300 * random() ** 2, 1 + 1.4 * random());
  }
  even(high); even(tone);
  const data = new Uint8Array(many * 4), at = (x: number, y: number) => high[wrap(y) * SIZE + wrap(x)]!, pack = (v: number, most: number) => Math.min(255, Math.max(0, ((v / most) * 0.5 + 0.5) * 255));
  for (let y = 0; y < SIZE; y += 1) for (let x = 0; x < SIZE; x += 1) { const i = y * SIZE + x; data[i * 4] = pack(at(x + 1, y) - at(x - 1, y), 3.2); data[i * 4 + 1] = pack(at(x, y + 1) - at(x, y - 1), 3.2); data[i * 4 + 2] = pack(high[i]!, 4); data[i * 4 + 3] = pack(tone[i]!, 4); }
  return Object.assign(new three.DataTexture(data, SIZE, SIZE, three.RGBAFormat), {wrapS: three.RepeatWrapping, wrapT: three.RepeatWrapping, magFilter: three.LinearFilter, minFilter: three.LinearMipmapLinearFilter, generateMipmaps: true, anisotropy: 8, needsUpdate: true});
}

/**
 * 按镜头远近取颗粒。p 的一格是最粗那层的一张；看得清几层就叠几层，最多三层，越近越细。返回 b 高低、a 深浅（都以 0 为正中），up 是沿 p 三个方向各有多陡。
 * 细的那层是慢慢冒出来的，镜头推近拉远都不跳
 */
export const FINE_GLSL = /* glsl */ `
    uniform sampler2D uGrain;
    vec4 finer(vec3 p, vec3 m, int many, out vec3 up){   // many：叠几层，从最细的叠起，最多 3
      vec3 w = sides(m), dx = dFdx(p), dy = dFdy(p); vec4 sum = vec4(0.); up = vec3(0.);
      vec3 ex = dFdx(vWorld), ey = dFdy(vWorld); float slant = clamp(length(cross(ex, ey))/max(max(dot(ex, ex), dot(ey, ey)), 1e-20), .01, 1.), flat_ = smoothstep(.04, .2, slant);   // 看过去有多斜，1 是正对着
      float foot = sqrt(length(dx)*length(dy)*slant) + 1e-12, top = floor(log(1./(foot*50.))/log(${FINER}.));      // foot：一个像素盖住几张。斜着看按窄的那个方向算，不然花纹横着放大、竖着压扁，平看过去的田像起了浪；再斜就淡掉
      if (flat_ <= 0.) return sum;
      for (int i = 0; i < many; i++) {
        float k = top - float(i); if (k < 0.) break;
        float times = pow(${FINER}., k), px = 1./(foot*times), show = flat_*smoothstep(50., 210., px)*(1. - smoothstep(6000., 34000., px)); vec3 q = p*times + k*vec3(.37, .71, .13), qx = dx*times, qy = dy*times;
        if (w.x > 0.) { vec4 t = (textureGrad(uGrain, q.yz, qx.yz, qy.yz)*2. - 1.0039)*w.x*show; sum += t; up.yz += t.rg; }
        if (w.y > 0.) { vec4 t = (textureGrad(uGrain, q.zx, qx.zx, qy.zx)*2. - 1.0039)*w.y*show; sum += t; up.zx += t.rg; }
        if (w.z > 0.) { vec4 t = (textureGrad(uGrain, q.xy, qx.xy, qy.xy)*2. - 1.0039)*w.z*show; sum += t; up.xy += t.rg; }
      }
      up *= smoothstep(.05, .7, slant);   // 斜着看，一点高低就显得很陡，收一收
      return sum;
    }`;

/** 垫的那一层。uSize 是几何体的长宽高，花纹的大小跟着东西自己的个头走；detail 给的强弱在 uFinish.x，hard 是粗糙的那种脾气 */
export const grain = ({hard, edge, nook, bend}: {hard: boolean; edge: boolean; nook: boolean; bend: boolean}) => /* glsl */ `
      { // 没挑材质时垫的底子
        vec3 dims = uSize*vSize; float lo = min(dims.x, min(dims.y, dims.z)), hi = max(dims.x, max(dims.y, dims.z)), body = max(max(dims.x + dims.y + dims.z - lo - hi, hi*.08), 1e-5)/max(vUnit, 1e-6);
        float s = .62/body, much = uFinish.x, foot = max(length(dFdx(vWorld)), length(dFdy(vWorld))); vec3 plain = n, up;
        // 长条的、棕黄色的多半是木头：花纹顺着长边拉开，成了一丝一丝的木纹，每一根深浅不同
        float most = max(albedo.r, .001), hue = (albedo.g - albedo.b)/max(albedo.r - albedo.b, .001), woody = (1. - metal)*step(albedo.b, albedo.g)*step(albedo.g, albedo.r)*smoothstep(.45, .7, 1. - albedo.b/most)*smoothstep(.1, .2, hue)*(1. - smoothstep(.6, .75, hue))*smoothstep(1.3, 2.2, hi/max(dims.x + dims.y + dims.z - lo - hi, 1e-6));
        vec3 run = 1. - woody*.93*step(vec3(hi*.999), dims);
        vec4 a = noiseOn(vOwn*s*run + vApart.xyz*7., normalize(vOwnN)), b = finer(vOwn*s*1.9*run + vApart.xyz*3., normalize(vOwnN), 3, up); up *= run; a += b.abba*vec4(.20, .16, .36, 0.);
        float worn = smoothstep(.36, .68, a.g), dusty = much*mix(1., .15, smoothstep(.3, .7, dot(albedo, vec3(.3333))));   // 积灰也是越浅的颜色越少：白的展台、白瓷，角上一圈灰看着是脏
        ${hard ? /* glsl */ `
        float coarse = much*mix(.5, 1., smoothstep(.7, .92, rough)), clean = coarse*mix(1., .35, smoothstep(.3, .75, dot(albedo, vec3(.3333))));   // 越浅的颜色越干净：白墙、纸、泡沫上的暗点看着是脏，不是质感
        albedo *= clamp(1. + clean*(.10*(a.r - .5) + .51*b.a + .26*b.b), .25, 1.8);
        albedo = mix(albedo, albedo*vec3(1.05, .985, .88), clean*smoothstep(.4, .8, a.a)*.3);
        albedo *= 1. + clean*((vApart.x - .5)*(.12 + .3*woody) + woody*.5*(a.r - .5));
        rough += coarse*(.1*(a.g - .5) - .16*b.a);
        n = ownBump(n, s*1.7, coarse*.0022/s); n = leaned(n, vOwn, up*coarse*.9*vUnit);` : /* glsl */ `
        float dull = much*smoothstep(.2, .62, rough);                  // 越亮的面越干净：瓷、漆只剩一点点
        albedo *= 1. + dull*(.05*(a.r - .5) + .10*b.a + .10*min(b.b, 0.) + woody*(.7*(a.r - .5) + .45*b.a + .2*(vApart.x - .5)));
        rough += (.3*much + .7*dull)*(.13*(a.g - .5) + .08*b.a);
        n = ownBump(n, s*1.3, dull*.0009/s); n = leaned(n, vOwn, up*(.25*much + .75*dull)*.11*vUnit*smoothstep(.02, .3, rough));`}
        ${edge ? /* glsl */ `
        { // 棱：离它越近，朝向越往外翻，像倒过圆角；摸得到的地方磨亮了${hard ? '，还磕掉了几处' : ''}
          vec3 dx = dFdx(vWorld), dy = dFdy(vWorld), A = cross(dy, plain), B = cross(plain, dx), out_ = vec3(0.); float det = dot(dx, A), round_ = much*${hard ? '.040' : '.030'}*max(lo, hi*.02), wide = max(round_, foot*1.2), rub = 0.; vec4 ex = dFdx(vEdge), ey = dFdy(vEdge);
          for (int i = 0; i < 4; i++) { vec3 g = (ex[i]*A + ey[i]*B)/(abs(det) + 1e-20)*sign(det); float l = length(g); if (l < 1e-7) continue; float far = vEdge[i]/l/wide${hard ? '*(1.15 - .8*smoothstep(.55, .8, a.g)) + .9*b.b + .3*b.a' : ''}, k = clamp(1. - far, 0., 1.); out_ -= g/l*k*sqrt(k); rub = max(rub, clamp(1. - far/2., 0., 1.)); }
          float keep = round_/wide; n = normalize(n + out_*keep); rub *= rub*keep*(.35 + .9*worn);
          albedo = mix(albedo, albedo*${hard ? '1.3 + .02' : '1.14 + .02'}*(1. - metal), rub*${hard ? '.8' : '.6'}*(1. - metal)); rough = mix(rough, rough*${hard ? '.85' : '.6'}, rub);
        }` : ''}
        ${bend ? /* glsl */ `{ // 凸处磨亮，凹处积灰
          float out_ = smoothstep(2., 7., vBend + 3.*b.b)*(.3 + .8*worn)*much, in_ = smoothstep(1., 6., -vBend - 2.*b.b)*dusty;
          albedo = mix(albedo, albedo*1.24 + .015*(1. - metal), out_*.75)*(1. - .4*in_); rough = mix(rough, rough*${hard ? '.88' : '.7'}, out_); }` : ''}
        ${nook ? /* glsl */ `{ vec3 dx = dFdx(vWorld), dy = dFdy(vWorld), A = cross(dy, plain), B = cross(plain, dx), g = (dFdx(vNook)*A + dFdy(vNook)*B)/(abs(dot(dx, A)) + 1e-20); float l = length(g); if (l > 1e-7) albedo *= mix(1., .58 + .42*smoothstep(0., much*.16*max(lo, hi*.02), vNook/l), dusty); }` : ''}
      }`;
