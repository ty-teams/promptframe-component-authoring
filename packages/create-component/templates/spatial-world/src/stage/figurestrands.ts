/**
 * 大缕的头发，像定格动画人偶那样捏出来的：每款三四十缕，一缕是一块圆润、一头尖的体积，一层压一层，缕和缕之间有清楚的沟。figurebody.ts 用，平时不用看。
 * 坐标和 figurehair.ts 一样：头的正中是原点，半个头高是 1。
 * 一款发型先定头发从哪儿来（from）、往哪儿去（to）：从头顶的旋来、往脖子去，就往四面盖；从额前来，就是往后梳。中间的走向是过这两点的一圈圈弧线。
 * 再写分几层，每层几缕、从几成走到几成。
 */
import type * as THREE from 'three';
import type {Strands} from './actorbody';
import {curve, ease, mix, seededRandom, type V3} from './maths';
import {along, cross, dot, unit, type Lump} from './sculpt';

/** 一层：几缕，沿经线从几成到几成（1 是发际线），离头皮多高，多厚；前后两层互相错开 */
type Row = {many: number; from: number; to: number; lift: number; thick: number; /** 起头多宽，1 是齐的，不写是收着的 */ root?: number; /** 起头就有几成高，不写是从底下钻出来的 */ rise?: number; /** 平均多粗，1 是正好挨着 */ size?: number};
type Cut = {
  from: V3; to: V3;
  /** 走着走着往旁边偏多少（弧度）。side 是起头朝哪边：0 是正前，正的是他的左边 */
  bend: (side: number, u: number) => number;
  /** 发梢跟着头摆多少，0 到 1 */
  loose: number;
  /** 发际线在额头和额角往下压几度 */
  brow?: number;
  /** 额前的往发际线外多盖出去几成 */
  fall?: number;
  /** 某处额外蓬多高 */
  puff?: (p: V3) => number;
  rows: Row[];
  /** 过了耳朵就直着往下垂，到这个高度为止（-0.6 在下巴边上） */
  floor?: number;
  /** 收到一处，再垂下一把马尾 */
  tail?: boolean;
};
type Lock = {path: V3[]; out: V3[]; wide: number[]; thick: number; dark: number; pick: number; /** 发梢跟着头摆多少，0 到 1 */ loose: number};
const CORE: V3 = [0, 0.12, -0.1];
/** 发际线：转到哪一侧，头发从多高开始长。鬓角垂下来，绕过耳朵，再到后颈 */
const LINE = curve([0, 18, 34, 45, 53, 60, 67, 76, 85, 97, 109, 121, 135, 155, 180], [37, 38, 37, 31, 20, 6, -8, -11, -5, -5, -13, -25, -37, -46, -48]);
const [DEG, WHORL, TIE]: [number, V3, V3] = [180 / Math.PI, unit([-0.1, 0.9, -0.42]), unit([0, 0.22, -0.98])];
const yawOf = (d: V3) => Math.atan2(d[0], d[2]) * DEG;

export const CUTS: Record<Strands, Cut> = {
  /** 短发：从头顶的旋往四面盖，额前的一起往他左边扫 */
  crop: {
    brow: 7, fall: 0.17,
    from: WHORL, to: unit([0, -1, -0.15]), bend: (side, u) => 0.9 * (1 - u) ** 3 + 1.25 * Math.max(0, Math.cos(side + 0.1)) ** 2 * ease(0.12, 0.62, u) - 0.5, loose: 0.4,
    puff: p => 0.08 * ease(0.2, 0.75, p[2]) * ease(0.1, 0.5, p[1]),
    rows: [
      {many: 25, from: 0.42, to: 1.06, lift: 0.025, thick: 0.055, size: 0.95},
      {many: 17, from: 0.14, to: 1, lift: 0.05, thick: 0.07},
      {many: 12, from: -0.02, to: 0.86, lift: 0.08, thick: 0.085, size: 1.1, rise: 0.12},
    ],
  },
  /** 往后梳：从额前的发际线起，先鼓起来再往后倒，过了后脑往下收 */
  combed: {
    from: unit([-0.32, 0.12, 0.94]), to: unit([0.1, -0.93, -0.5]), bend: () => 0, loose: 0.22,
    puff: p => 0.065 * ease(0.1, 0.6, p[2]) * ease(0.3, 0.7, p[1]),
    rows: [
      {many: 31, from: 0.45, to: 1.03, lift: 0.025, thick: 0.055, size: 0.95},
      {many: 33, from: 0.03, to: 0.94, lift: 0.045, thick: 0.065, root: 0.6, rise: 0.6},
      {many: 39, from: -0.01, to: 0.86, lift: 0.062, thick: 0.065, root: 0.65, rise: 0.75},
    ],
  },
  /** 齐耳：头路偏一点，往两边垂，额前的绕过脸往鬓边走，发尾往里收 */
  lob: {
    from: unit([0.2, 0.95, 0.2]), to: unit([0, -1, -0.12]), floor: -0.6,
    bend: (side, u) => { const s = Math.atan2(Math.sin(side), Math.cos(side)); return Math.sign(s) * Math.max(0, 1.2 - 0.85 * Math.abs(s)) * ease(0.08, 0.4, u); },
    puff: () => 0.05, loose: 0.75,
    rows: [
      {many: 21, from: 0.2, to: 1.02, lift: 0.04, thick: 0.07, rise: 0.4},
      {many: 17, from: 0.06, to: 0.99, lift: 0.075, thick: 0.08, rise: 0.4},
      {many: 15, from: 0, to: 0.95, lift: 0.11, thick: 0.085, rise: 0.6},
    ],
  },
  /** 扎起来：四面都往后收到一处，再垂成一把马尾 */
  tied: {
    from: unit([0, -0.32, 0.95]), to: TIE, bend: () => 0, loose: 0.05, tail: true, puff: p => 0.05 * ease(0, 0.6, p[2]) * ease(0.2, 0.7, p[1]),
    rows: [
      {many: 33, from: 0.035, to: 0.96, lift: 0.015, thick: 0.045, root: 0.8},
      {many: 31, from: 0.02, to: 1, lift: 0.03, thick: 0.055, root: 0.6, rise: 0.6},
    ],
  },
};

export function strandsOf(three: typeof THREE, kind: Strands, long: number, head: {bare: Lump; full: Lump}, onSkin: (head: Lump, from: V3, dir: V3) => V3, fine: number, hat = false) {
  const tie: V3 = hat ? unit([0, -0.12, -1]) : TIE; // 戴帽子就扎低一点，不从帽檐里顶出来
  const cut = CUTS[kind].tail ? {...CUTS[kind], to: tie} : CUTS[kind], line = (yaw: number) => LINE(Math.abs(yaw)) - (cut.brow ?? 0) * ease(64, 40, Math.abs(yaw)), inside = (d: V3) => Math.asin(d[1]) * DEG > line(yawOf(d));
  const random = seededRandom(20261230), coarse = fine > 1.5;
  const outward = ([x, y, z]: V3): V3 => unit([x, y - Math.min(0.15, Math.max(-0.7, y)), z + 0.1]);
  const [position, normal, uv, bake, faces, sway, aside]: number[][] = [[], [], [], [], [], [], []];
  const axis = unit([0, 1, 2].map(k => cut.to[k]! - cut.from[k]!) as V3), face = unit(along([0, 0, 1], axis, -axis[2])), left = cross(axis, face);
  /** 从来处到去处的一条弧，side 是朝哪边绕（0 朝脸），u 从 0 走到 1 */
  const ray = (side: number, u: number): V3 => {
    const w = [0, 1, 2].map(k => face[k]! * Math.cos(side) - left[k]! * Math.sin(side)) as V3, off = cross(axis, w), c = off.map(v => v * dot(cut.from, off)) as V3;
    const turn = (q: V3) => { const d = along(q, c, -1); return Math.atan2(dot(d, w), dot(d, axis)); };
    const [a0, a1] = [(turn(cut.from) + Math.PI * 2) % (Math.PI * 2), turn(cut.to)], a = mix(a0, a1, u), big = Math.hypot(...along(cut.from, c, -1));
    return unit(along(along(c, axis, Math.cos(a) * big), w, Math.sin(a) * big));
  };
  /** 粗的那一套只替细的投影子，收在里面一点，免得在细的上面投出麻点 */
  const at = (d: V3, tall: number): V3 => { const p = onSkin(head.bare, CORE, d); return along(p, outward(p), coarse ? tall * 0.8 - 0.02 : tall); };

  const locks: Lock[] = [];
  // 最底下垫一层细密的，从头走到尾，上面几层岔开时露出来的是头发，不是头皮
  const swept = cut.from[1] < 0.8; // 从额前往后梳的，发际线上看见的就是起头：起头和垫底那块一样深浅，慢慢鼓出来，看不出接缝
  const under: Row = {many: cut.floor === undefined ? 34 : 46, from: cut.tail ? 0.025 : 0, to: 1.03, lift: 0.012, thick: 0.05, root: cut.rows[0]!.root ?? 0.8, size: 1.25};
  [under, ...cut.rows].forEach((row, tier) => {
    const layer = Math.max(0, tier - 1), top = tier === cut.rows.length;
    const [gap, shift] = [Math.PI * 2 / row.many, layer * 0.37];
    for (let i = 0; i < row.many; i += 1) {
      const side = (i + 0.5 + shift + (random() - 0.5) * 0.3) * gap, pick = random(), [size, sway, hook] = [(row.size ?? 1) * (tier ? [1.4, 1.4, 0.95, 0.95, 0.95, 0.6, 0.6][Math.floor(random() * 7)]! : 1), (random() - 0.5) * 0.1, (random() - 0.5) * 0.22];
      const way = (u: number, aside = 0) => ray(side + aside + cut.bend(side, u) + sway * Math.sin(u * 9 + i) + hook * (!tier ? 0 : cut.floor === undefined ? 1 : 0.4) * u * u, u);
      let [begin, end] = [-1, 0];
      for (let u = 0; u < 1; u += 0.01) if (inside(way(u)) && (cut.floor === undefined || way(u)[1] > -0.12)) { if (begin < 0) begin = u; end = u; } else if (begin >= 0 && u - end > 0.12) break;
      if (begin < 0 || end - begin < 0.2) continue;
      const brink = Math.abs(yawOf(way(begin))), inset = swept && brink > 46 && (brink < 80 || cut.tail) ? 0.05 : 0; // 太阳穴往里退，不戳到脸上；马尾的后颈也退，下沿才整齐
      const [a, b] = [mix(begin, end, Math.max(-0.02, inset + row.from + (random() - 0.5) * (row.root ? 0.015 : 0.1))), mix(begin, end, row.to + (cut.floor === undefined && !cut.tail ? 0.3 * (long - 1) : 0) + (cut.fall ?? 0) * Math.max(0, Math.cos(side + 0.35)) + (random() - 0.5) * (layer ? 0.26 : 0.08))];
      if (cut.floor !== undefined && Math.abs(yawOf(way(b))) < 52) continue; // 不许挂到脸前面
      const low = cut.floor === undefined ? 0 : mix(b > end ? 1 : 0.93, 1, random()) * (cut.floor - (long - 1) * 0.8);
      const n = coarse ? 8 : tier ? 24 : 14, path: V3[] = [], out: V3[] = [], wide: number[] = [];
      let edge: V3 | undefined;
      for (let j = 0; j <= n; j += 1) {
        const u = j / n, go = mix(a, b, cut.floor === undefined ? u : Math.min(1, u / 0.62)), p = onSkin(head.bare, CORE, way(go)), puff = cut.puff?.(p) ?? 0;
        const tall = (row.lift + puff * [0.3, 0.7, 1][layer]! * (tier ? 1 : 0.8) + 0.03 * Math.sin(u * Math.PI)) * mix(1, layer ? 1 : 0.3, ease(0.55, 1, u)) * mix(row.rise ?? 0.1, 1, ease(0, 0.3, u)) - 0.02 * (1 - ease(0, 0.2, u)) + (layer ? 0.045 * ease(0.45, 0.95, u) : 0); // 尖搭在下面那层上，不扎进去
        path.push(at(way(go), tall)); out.push(outward(p));
        if (cut.floor !== undefined && u > 0.62) { // 往下垂：先直着，末了往里收
          const from = edge ??= path[j - 1]!, down = (u - 0.62) / 0.38, away = unit([from[0], 0, from[2] + 0.1]);
          path[j] = along([from[0], mix(from[1], low, down), from[2]], away, 0.05 * Math.sin(down * 2.2) - 0.2 * down ** 2.4); out[j] = unit(along([0, 0, 0].map((_, k) => outward(from)[k]! * Math.max(0, 1 - down * 2.5)) as V3, [away[0], -0.4 * down ** 2, away[2]], Math.min(1, down * 2.5)));
        }
        const room = Math.min(0.15, Math.max(0.05, Math.hypot(...along(way(go, gap / 2), way(go, -gap / 2), -1)) * 0.6));
        wide.push(Math.min(0.18, room * size) * (row.root ? Math.sqrt(Math.min(1, 0.015 + u * 6)) : 1) * mix(row.root ?? 0.4, 1, ease(0, 0.4, u)) * Math.max(0, 1 - u ** (cut.floor === undefined ? 1.8 : 4)) + 0.003);
      }
      if (top && !cut.tail && i % 3 === 1) { // 随处岔出来几根细的
        const off = (random() - 0.5) * 0.34, long_ = path.map((p, j) => { const u = j / n, q = along(p, outward(p), row.thick * (0.9 - 0.75 * u * u) * ease(0, 0.3, u)); return along(q, unit(cross(unit(along(path[n]!, path[0]!, -1)), out[j]!)), off * (0.3 + 0.5 * u)); });
        locks.push({path: long_, out, wide: wide.map((w, j) => Math.min(w, 0.026 * ease(0, 0.12, j / n) * (1 - (j / n) ** 2) + 0.002)), thick: 0.022, dark: 1, pick: random(), loose: Math.min(1, cut.loose * 1.6)});
      }
      locks.push({path, out, wide, thick: row.thick * (0.85 + 0.3 * pick), dark: tier ? [0.78, 0.9, 1][layer] ?? 1 : 0.72, pick, loose: cut.loose});
    }
  });

  if (cut.tail) for (let i = 0; i < (coarse ? 7 : 15); i += 1) { // 马尾：十来缕抱成一把，外圈的先散开
    const a = i * 2.4, r = Math.sqrt((i + 0.5) / 15), reach = 1.15 * long * mix(0.75, 1.05, random()), n = coarse ? 8 : 22, root = at(tie, 0.03), path: V3[] = [], out: V3[] = [], wide: number[] = [];
    for (let j = 0; j <= n; j += 1) {
      const u = j / n, fat = r * (0.05 + 0.15 * Math.sin(Math.min(1, u * 1.25) * 2.5)), side = Math.cos(a) * fat, back = Math.sin(a) * fat;
      path.push([root[0] + side + 0.04 * Math.sin(u * 4), root[1] + 0.09 * Math.sin(Math.min(1, u * 3.2) * 1.57) - reach * u ** 1.5 + back * (1 - u), root[2] + 0.06 - 0.24 * Math.sin(Math.min(1, u * 1.7) * 1.57) + 0.12 * u * u - Math.abs(back) * 0.5 - back * u * 0.5]);
      out.push(unit([side * 6, 0.5 * (1 - u) + 0.05, -0.55 - back * 3])); wide.push(0.13 * mix(0.5, 1, ease(0, 0.3, u)) * Math.max(0, 1 - u ** 2.6) ** 0.85 + 0.003);
    }
    locks.push({path, out, wide, thick: 0.08, dark: mix(0.75, 1, r), pick: random(), loose: 1});
  }
  if (cut.tail) { // 发根缠一圈
    const root = at(tie, 0.1), n = coarse ? 8 : 20, turn = Array.from({length: n + 1}, (_, j) => j / n * 6.6);
    locks.push({path: turn.map(a => [root[0] + Math.cos(a) * 0.085, root[1] + 0.05 + Math.sin(a) * 0.085, root[2]]), out: turn.map(a => [Math.cos(a), Math.sin(a), 0]), wide: turn.map(() => 0.05), thick: 0.035, dark: 0.7, pick: 0.2, loose: 0});
  }
  // 鬓角：左右各一片，尖朝下
  if (cut.floor === undefined) for (const side of [-1, 1]) for (const [k, on] of [[[57, 37], [62, 22], [66, 8], [69, -5], [71, -15]], [[64, 34], [74, 22], [81, 10], [84, -1]]].slice(0, cut.tail ? 1 : 2).entries()) {
    const n = coarse ? 6 : 14, [yaw, pitch] = [0, 1].map(j => curve(on.map((_, i) => i / (on.length - 1)), on.map(p => p[j]!))), path: V3[] = [], out: V3[] = [], wide: number[] = [];
    for (let j = 0; j <= n; j += 1) { const u = j / n, [ry, rp] = [side * yaw!(u) / DEG, pitch!(u) / DEG], p = at([Math.sin(ry) * Math.cos(rp), Math.sin(rp), Math.cos(ry) * Math.cos(rp)], 0.022 * Math.sin(Math.min(1, u * 1.6) * 1.57) * (1 - 0.6 * u)); path.push(p); out.push(outward(p)); wide.push(0.11 * Math.sqrt(Math.min(1, 0.015 + u * 3)) * Math.max(0, 1 - u ** 1.9) ** 0.8 + 0.003); }
    locks.push({path, out, wide, thick: 0.05, dark: 0.9, pick: 0.55 + 0.2 * k, loose: 0});
  }

  // 额角到鬓边：几根细的从额前那片搭到鬓角上，折角处就不是一条直边
  if (swept) for (const side of [-1, 1]) for (const on of [[[44, 40], [54, 30], [62, 17], [67, 4]], [[50, 38], [57, 24], [62, 10], [66, -4]], [[38, 43], [50, 36], [63, 28], [76, 22]], [[55, 34], [60, 16], [65, 1], [68, -11]]]) {
    const n = coarse ? 6 : 16, [yaw, pitch] = [0, 1].map(j => curve(on.map((_, i) => i / 3), on.map(q => q[j]! + (random() - 0.5) * 3))), path: V3[] = [], out: V3[] = [], wide: number[] = [];
    for (let j = 0; j <= n; j += 1) { const u = j / n, [ry, rp] = [side * yaw!(u) / DEG, pitch!(u) / DEG], q = at([Math.sin(ry) * Math.cos(rp), Math.sin(rp), Math.cos(ry) * Math.cos(rp)], 0.012 + 0.026 * Math.sin(u * Math.PI)); path.push(q); out.push(outward(q)); wide.push(0.034 * Math.sqrt(Math.min(1, 0.02 + u * 4)) * Math.max(0, 1 - u ** 2) + 0.002); }
    locks.push({path, out, wide, thick: 0.03, dark: 0.95, pick: random(), loose: 0.1});
  }

  /** 扫成一块封闭的体积：上面拱，底下平，起头圆，末端尖 */
  for (const {path, out, wide, thick, dark, pick, loose} of locks) {
    const [start, n, around] = [position.length / 3, path.length - 1, coarse ? 7 : thick < 0.055 ? 9 : 14];
    let far = 0;
    path.forEach((p, j) => {
      const u = j / n, t = unit([0, 1, 2].map(k => path[Math.min(n, j + 1)]![k]! - path[Math.max(0, j - 1)]![k]!) as V3), s = unit(cross(t, out[j]!)), up = cross(s, t);
      if (j) far += Math.hypot(...p.map((v, k) => v - path[j - 1]![k]!));
      const w = wide[j]!, h = Math.min(thick, w * 0.62) * ease(-0.06, 0.34, u) + 0.002;
      for (let i = 0; i <= around; i += 1) {
        const a = -Math.PI / 2 + i / around * Math.PI * 2, [c, d] = [Math.cos(a), Math.sin(a)], x = Math.sign(c) * Math.abs(c) ** 0.8 * w; // 接缝压在底下
        position.push(...along(along(p, s, x), up, h * (d > 0 ? d ** 0.9 : 0.5 * d) - x * x * 0.5));
        const facing = unit(along([0, 1, 2].map(k => s[k]! * c / w + up[k]! * d / h) as V3, out[j]!, 0.25 / h));
        normal.push(...facing); aside.push(...unit(cross(t, facing)));
        uv.push(pick * 50 + x * 3, far);
        const deep = dark * mix(0.3, 1, ease(-0.1, 0.75, d)) * mix(0.55, 1, ease(0, 0.3, u)), calm = swept ? ease(0.04, 0.3, u) : 1;
        bake.push(mix(0.68, deep, calm), u, pick);
        sway.push(loose * u * u);
      }
      if (j < n) for (let i = 0; i < around; i += 1) { const a = start + j * (around + 1) + i; faces.push(a, a + around + 1, a + 1, a + 1, a + around + 1, a + around + 2); }
    });
  }

  // 贴着头皮垫一整块，缝里不露肉；边上压到零，让最底下一层的发尖盖过去
  const [round, tiers, start] = [coarse ? 40 : 96, coarse ? 6 : 14, position.length / 3];
  for (let i = 0; i <= tiers; i += 1) for (let j = 0; j <= round; j += 1) {
    const yaw = j / round * 360 - 180, low = line(yaw) + 3, pitch = mix(low, 90, (i / tiers) ** 1.4), [ry, rp] = [yaw / DEG, pitch / DEG];
    const p = onSkin(head.bare, CORE, [Math.sin(ry) * Math.cos(rp), Math.sin(rp), Math.cos(ry) * Math.cos(rp)]), out = outward(p);
    position.push(...along(p, out, -0.004 + (swept ? 0.022 : 0.04) * ease(0, 12, pitch - low) + (!swept ? 0.045 * Math.exp(-(Math.acos(Math.min(1, dot(cut.from, unit(along(p, CORE, -1))))) ** 2) / 0.09) : 0)));
    const d = unit(along(p, CORE, -1)); // 丝的走向和上面的头发一致：绕着“从哪来、往哪去”那根轴排
    normal.push(...out); uv.push(Math.atan2(dot(d, left), dot(d, face)) * 3, Math.acos(dot(d, axis))); bake.push(swept ? 0.68 : 0.72, 0.5, 0.5); sway.push(0); aside.push(...unit(cross(axis, out)));
    if (i < tiers && j < round) { const a = start + i * (round + 1) + j; faces.push(a, a + 1, a + round + 1, a + 1, a + round + 2, a + round + 1); }
  }

  const shape = new three.BufferGeometry();
  shape.setAttribute('position', new three.Float32BufferAttribute(position, 3));
  shape.setAttribute('normal', new three.Float32BufferAttribute(normal, 3));
  shape.setAttribute('uv', new three.Float32BufferAttribute(uv, 2));
  shape.setAttribute('aBake', new three.Float32BufferAttribute(bake, 3));
  shape.setAttribute('aSide', new three.Float32BufferAttribute(aside, 3)); // 横着的方向，着色按它排发丝
  shape.setIndex(faces);
  /** 离头发多远，只给脸上的暗部用 */
  const dots = locks.flatMap(({path, wide}) => path.flatMap((p, j) => j % 3 ? [] : [[...p, wide[j]!]]));
  const field: Lump = (x, y, z) => { let best = 0.3; for (const [a, b, c, w] of dots) best = Math.min(best, Math.hypot(a! - x, b! - y, c! - z) - Math.min(0.1, w! * 0.6)); return best; };
  return {shape, field, sway};
}
