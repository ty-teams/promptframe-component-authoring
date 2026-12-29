/**
 * 金币：近看有浮雕、有压出来的边、有一道道齿的币。勋章、印章、徽标、铭牌也这样做。
 *
 *   const coins = createSolids(stage, {count: 14, ...mint(three, {front: ship, back: wreath})});
 *   coins.place(i, [x, 0.0165, z]);           // 平放时中心离桌面半个厚度
 *
 * 浮雕怎么来：正反两面各是几层剪影，用画布的画笔画在 -1 到 1 的方格里（y 朝上），createRelief 量出每一点离剪影的边有多远，照它鼓起来。
 * 所以只管画平面的形状：两样东西之间留一条缝，就各鼓各的。high 是多高，soft 是从边上走多远才到顶，都以币的半径为 1。
 * 像金子靠四处：凹的地方积了暗色，凸的地方磨亮了，细划痕，边上的齿是真的形状。
 */
import type * as THREE from 'three';
import {clamp01, hex} from '../../stage/maths';
import type {Matter} from '../../stage/solids';

type Pen = OffscreenCanvasRenderingContext2D;
export type Layer = {draw(pen: Pen): void; high: number; soft: number};
export const COIN = {radius: 0.108, thick: 0.033, reeds: 128};

const TAU = Math.PI * 2, STEEP = 4;

/** 几层剪影变成一张图：红绿是坡度，蓝是多高，透明度是多凹 */
function createRelief(size: number, layers: Layer[]) {
  const cells = size * size, high = new Float32Array(cells), canvas = new OffscreenCanvas(size, size), pen = canvas.getContext('2d', {willReadFrequently: true})!;
  const row = new Float32Array(size), feet = new Int32Array(size), walls = new Float32Array(size + 1);
  /** 每一格离最近的零有多远（平方），先竖着量，再横着量 */
  const measure = (field: Float32Array, start: number, step: number) => {
    for (let i = 0; i < size; i += 1) row[i] = field[start + i * step]!;
    let k = 0;
    feet[0] = 0; walls[0] = -1e9; walls[1] = 1e9;
    for (let q = 1; q < size; q += 1) {
      let s: number;
      do { const p = feet[k]!; s = (row[q]! + q * q - row[p]! - p * p) / (2 * (q - p)); } while (s <= walls[k]! && (k -= 1) >= 0);
      k += 1; feet[k] = q; walls[k] = s; walls[k + 1] = 1e9;
    }
    k = 0;
    for (let q = 0; q < size; q += 1) { while (walls[k + 1]! < q) k += 1; const p = feet[k]!; field[start + q * step] = (q - p) ** 2 + row[p]!; }
  };
  /** 横竖各推平几遍 */
  const smooth = (from: Float32Array, wide: number, times: number) => {
    let now = from;
    for (let pass = 0; pass < times * 2; pass += 1) {
      const next = new Float32Array(cells), step = pass % 2 ? size : 1, across = pass % 2 ? 1 : size;
      for (let line = 0; line < size; line += 1) {
        let sum = 0;
        const at = (i: number) => now[line * across + Math.min(size - 1, Math.max(0, i)) * step]!;
        for (let i = -wide; i <= wide; i += 1) sum += at(i);
        for (let i = 0; i < size; i += 1) { next[line * across + i * step] = sum / (wide * 2 + 1); sum += at(i + wide + 1) - at(i - wide); }
      }
      now = next;
    }
    return now;
  };
  for (const layer of layers) {
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.clearRect(0, 0, size, size);
    pen.setTransform(size / 2, 0, 0, -size / 2, size / 2, size / 2);
    pen.fillStyle = pen.strokeStyle = '#fff'; pen.lineCap = pen.lineJoin = 'round';
    layer.draw(pen);
    const ink = pen.getImageData(0, 0, size, size).data, field = new Float32Array(cells);
    for (let i = 0; i < cells; i += 1) field[i] = ink[i * 4 + 3]! > 127 ? 1e9 : 0;
    for (let x = 0; x < size; x += 1) measure(field, x, size);
    for (let y = 0; y < size; y += 1) measure(field, y * size, 1);
    for (let i = 0; i < cells; i += 1) if (field[i]! > 0) { const u = 1 - Math.min(1, (Math.sqrt(field[i]!) * 2) / size / layer.soft); field[i] = layer.high * Math.sqrt(1 - u * u); }
    const round = smooth(field, Math.round(layer.soft * size * 0.04), 2);                // 胖的形状鼓到中间会有一道棱，磨圆
    for (let i = 0; i < cells; i += 1) high[i] = Math.max(high[i]!, round[i]!);
  }
  const crisp = smooth(high, 1, 2), wide = smooth(high, Math.round(size / 90), 2), top = Math.max(...layers.map(layer => layer.high)), out = new Uint8Array(cells * 4);
  for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) {
    const i = y * size + x, j = ((size - 1 - y) * size + x) * 4, at = (dx: number, dy: number) => crisp[Math.min(size - 1, Math.max(0, y + dy)) * size + Math.min(size - 1, Math.max(0, x + dx))]!;
    const slope = (d: number) => 255 * clamp01(0.5 + (d * size) / 4 / STEEP);
    out[j] = slope(at(1, 0) - at(-1, 0)); out[j + 1] = slope(at(0, -1) - at(0, 1)); out[j + 2] = (255 * crisp[i]!) / top; out[j + 3] = 255 * clamp01(0.5 + ((wide[i]! - crisp[i]!) / top) * 1.2);
  }
  return out;
}

/** 正反两面压在一枚币上。返回的可以直接展开进 createSolids */
export function mint(three: typeof THREE, {front, back, color = hex('#e9b04a'), size = 1024}: {front: Layer[]; back: Layer[]; color?: [number, number, number]; size?: number}): Matter {
  const faces = [front, back].map(layers => createRelief(size, layers)), both = new Uint8Array(size * size * 8);
  for (let y = 0; y < size; y += 1) faces.forEach((face, i) => both.set(face.subarray(y * size * 4, (y + 1) * size * 4), (y * 2 + i) * size * 4));
  const texture = new three.DataTexture(both, size * 2, size);
  Object.assign(texture, {magFilter: three.LinearFilter, minFilter: three.LinearMipmapLinearFilter, generateMipmaps: true, anisotropy: 8, needsUpdate: true});

  // 转一圈的剖面：平的底、压出来的一圈边、倒角，侧面一道道齿
  const {radius: r, thick, reeds} = COIN, h = thick / 2, floor = h * 0.78, half: [number, number][] = [[0, floor], [0.4, floor], [0.8, floor], [0.905, floor], [0.918, h * 0.93], [0.93, h], [0.968, h], [0.984, h * 0.94], [0.992, h * 0.84], [1, h * 0.72], [1, h * 0.1]];
  const ring = [...half, ...half.map(([a, b]): [number, number] => [a, -b]).reverse()], around = reeds * 6, spots: number[] = [], index: number[] = [];
  ring.forEach(([a, y]) => { for (let i = 0; i <= around; i += 1) { const turn = (i / around) * TAU, cut = a > 0.99 ? 0.013 * (a - 0.984) / 0.016 * (0.5 - 0.5 * Math.cos(turn * reeds)) ** 0.7 : 0; spots.push(Math.sin(turn) * r * (a - cut), y, Math.cos(turn) * r * (a - cut)); } });
  for (let j = 0; j < ring.length - 1; j += 1) for (let i = 0; i < around; i += 1) { const a = j * (around + 1) + i, b = a + around + 1; index.push(a, b, a + 1, a + 1, b, b + 1); }
  const geometry = new three.BufferGeometry();
  geometry.setAttribute('position', new three.Float32BufferAttribute(spots, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();

  return {
    geometry, color, metal: 1, roughness: 0.26, uniforms: {uMint: {value: texture}}, declare: 'uniform sampler2D uMint;',
    surface: /* glsl */ `{
      float far = length(vLocal.xz)/${r.toFixed(4)}, face = step(.5, abs(normalize(vOwnN).y))*step(far, .925), under = step(vLocal.y, 0.);
      vec2 q = vLocal.xz/${r.toFixed(4)}*vec2(under > .5 ? -1. : 1., -1.);
      vec4 cut = textureGrad(uMint, vec2((clamp(q.x, -.99, .99)*.5 + .5 + under)*.5, q.y*.5 + .5), dFdx(q)*vec2(.25, .5), dFdy(q)*vec2(.25, .5));
      vec4 film = ownNoise(6.), spot = ownNoise(34.);
      vec2 up = (cut.rg - .5)*${(2 * STEEP).toFixed(1)}*face;
      n = leaned(n, vOwn, vec3(up.x*(under > .5 ? -1. : 1.), 0., -up.y));
      float valley = smoothstep(.86, 1., 1. - (far - .984)/.016)*step(.99, far);                         // 齿和齿之间
      float deep = max(face*smoothstep(.5, .74, cut.a), step(.905, far)*step(far, .93)*.8), worn = face*smoothstep(.45, .95, cut.b) + step(.93, far)*(1. - valley);
      vec3 a = vOwn*mat3(.8, 0., .6, 0., 1., 0., -.6, 0., .8);
      float hair = smoothstep(.66, .74, noiseOn(a*vec3(9., 9., 150.) + vPick.xyz, vec3(0., 1., 0.)).b)*fadeDetail(a*vec3(9., 9., 150.));    // 一道道细划痕
      albedo *= mix(1., .82 + .3*film.r, .8); albedo = mix(albedo, albedo*vec3(.3, .2, .13), deep*(.55 + .45*spot.r)); albedo = mix(albedo, albedo*vec3(.5, .4, .3), valley*.7);
      rough += .16*(1. - worn)*film.g + .22*deep - .06*worn + .1*hair;
      n = ownBump(n, 40., .00012);
    }`,
  };
}

// ---------------------------------------------------------------- 两面的图案
const ring = (pen: Pen, r: number, count: number, one: (i: number) => void) => { for (let i = 0; i < count; i += 1) { pen.save(); pen.rotate((-i / count) * TAU); pen.translate(0, r); one(i); pen.restore(); } };
const dots: Layer = {high: 0.03, soft: 0.014, draw: pen => ring(pen, 0.865, 96, () => { pen.beginPath(); pen.arc(0, 0, 0.015, 0, TAU); pen.fill(); })};
/** 一句话绕着边走，space 是两个字隔几度 */
const legend = (words: string, r: number, size: number, space: number): Layer => ({high: 0.034, soft: 0.016, draw: pen => {
  pen.font = `700 100px "Noto Serif CJK SC","Noto Serif SC",serif`; pen.textAlign = 'center';
  [...words].forEach((letter, i) => { pen.save(); pen.rotate((-(i - (words.length - 1) / 2) * space * Math.PI) / 180); pen.translate(0, r); pen.scale(size / 100, -size / 100); pen.fillText(letter, 0, 0); pen.restore(); });
}});
/** 一块帆：上窄下宽，下边兜着风 */
const sail = (pen: Pen, x: number, y: number, top: number, low: number, tall: number, belly = 0.035) => {
  pen.beginPath(); pen.moveTo(x - top, y + tall); pen.quadraticCurveTo(x, y + tall - 0.012, x + top, y + tall); pen.quadraticCurveTo(x + (top + low) / 2 + belly, y + tall * 0.45, x + low, y);
  pen.quadraticCurveTo(x, y + belly * 1.6, x - low, y); pen.quadraticCurveTo(x - (top + low) / 2 + belly * 0.4, y + tall * 0.5, x - top, y + tall); pen.fill();
};
const line = (pen: Pen, wide: number, ...points: [number, number][]) => { pen.lineWidth = wide; pen.beginPath(); points.forEach(([x, y], i) => (i ? pen.lineTo(x, y) : pen.moveTo(x, y))); pen.stroke(); };

/** 正面：一条三桅船，满帆，底下几道浪 */
export const ship: Layer[] = [
  dots, legend('LVX · IN · TENEBRIS · MDCCXX', 0.69, 0.145, 10.2),
  {high: 0.016, soft: 0.012, draw: pen => {                                                                // 缆绳
    for (const [x, y] of [[-0.3, 0.3], [0.02, 0.46], [0.32, 0.32]] as const) for (const d of [-0.17, -0.1, 0.1, 0.17]) line(pen, 0.007, [x, y], [x + d, -0.2]);
    line(pen, 0.008, [0.32, 0.32], [0.62, -0.02]); line(pen, 0.008, [0.32, 0.12], [0.58, -0.05]);
  }},
  {high: 0.03, soft: 0.012, draw: pen => { line(pen, 0.022, [-0.3, -0.2], [-0.3, 0.42]); line(pen, 0.024, [0.02, -0.2], [0.02, 0.57]); line(pen, 0.022, [0.32, -0.2], [0.32, 0.43]); line(pen, 0.02, [0.4, -0.14], [0.65, 0]); }},
  {high: 0.056, soft: 0.05, draw: pen => {
    sail(pen, 0.02, 0.36, 0.075, 0.1, 0.1); sail(pen, 0.02, 0.15, 0.11, 0.145, 0.19); sail(pen, 0.02, -0.12, 0.15, 0.165, 0.24);
    sail(pen, -0.3, 0.25, 0.06, 0.08, 0.09); sail(pen, -0.3, 0.07, 0.085, 0.11, 0.16); sail(pen, -0.3, -0.12, 0.115, 0.125, 0.17);
    sail(pen, 0.32, 0.26, 0.055, 0.075, 0.09); sail(pen, 0.32, 0.08, 0.08, 0.105, 0.16); sail(pen, 0.32, -0.11, 0.11, 0.12, 0.17);
    pen.beginPath(); pen.moveTo(0.46, 0.2); pen.quadraticCurveTo(0.5, 0.06, 0.62, -0.01); pen.lineTo(0.46, -0.06); pen.fill();
  }},
  {high: 0.034, soft: 0.02, draw: pen => { for (const [x, y] of [[-0.3, 0.42], [0.02, 0.57], [0.32, 0.43]] as const) { pen.beginPath(); pen.moveTo(x, y + 0.02); pen.quadraticCurveTo(x - 0.06, y + 0.045, x - 0.13, y + 0.012); pen.quadraticCurveTo(x - 0.06, y + 0.01, x, y - 0.02); pen.fill(); } }},
  {high: 0.062, soft: 0.06, draw: pen => { pen.beginPath(); pen.moveTo(-0.5, -0.1); pen.lineTo(-0.44, -0.1); pen.quadraticCurveTo(-0.36, -0.185, 0, -0.19); pen.quadraticCurveTo(0.3, -0.19, 0.46, -0.135); pen.quadraticCurveTo(0.42, -0.3, 0.32, -0.36); pen.lineTo(-0.38, -0.36); pen.quadraticCurveTo(-0.47, -0.28, -0.5, -0.1); pen.fill(); }},
  {high: 0.074, soft: 0.01, draw: pen => { line(pen, 0.013, [-0.47, -0.215], [0, -0.25], [0.43, -0.205]); for (let i = 0; i < 9; i += 1) { pen.beginPath(); pen.arc(-0.36 + i * 0.088, -0.295, 0.014, 0, TAU); pen.fill(); } }},
  {high: 0.046, soft: 0.022, draw: pen => {
    for (let k = 0; k < 4; k += 1) { const y = -0.375 - k * 0.062, wide = 0.6 - k * 0.085; pen.lineWidth = 0.03; pen.beginPath(); for (let i = 0; i <= 60; i += 1) { const x = -wide + (i / 60) * wide * 2, up = y + 0.02 * Math.abs(Math.sin(x * 13 + k * 1.3)) * 1.3; if (i) pen.lineTo(x, up); else pen.moveTo(x, up); } pen.stroke(); }
  }},
];

/** 反面：月桂枝围着一颗亮星 */
export const wreath: Layer[] = [
  dots,
  {high: 0.03, soft: 0.02, draw: pen => { pen.lineWidth = 0.02; for (const s of [-1, 1]) { pen.beginPath(); pen.arc(0, 0, 0.6, -Math.PI / 2 + s * 0.06, -Math.PI / 2 + s * 2.72, s < 0); pen.stroke(); } }},
  {high: 0.05, soft: 0.035, draw: pen => { for (const s of [-1, 1]) for (let i = 0; i < 17; i += 1) for (const side of [-1, 1]) { const a = -Math.PI / 2 + s * (0.2 + i * 0.15); pen.save(); pen.translate(Math.cos(a) * 0.6, Math.sin(a) * 0.6); pen.rotate(a + s * (Math.PI / 2 - side * 0.62)); pen.beginPath(); pen.moveTo(0.012, 0); pen.quadraticCurveTo(0.075, 0.05, 0.16, 0); pen.quadraticCurveTo(0.075, -0.05, 0.012, 0); pen.fill(); pen.restore(); } }},
  {high: 0.02, soft: 0.012, draw: pen => ring(pen, 0.3, 48, i => line(pen, 0.009, [0, 0], [0, i % 2 ? 0.05 : 0.1]))},
  {high: 0.066, soft: 0.07, draw: pen => ring(pen, 0, 8, i => { const far = i % 2 ? 0.17 : 0.27; pen.beginPath(); pen.moveTo(-0.045, 0.06); pen.lineTo(0, far); pen.lineTo(0.045, 0.06); pen.lineTo(0, 0); pen.fill(); })},
];
