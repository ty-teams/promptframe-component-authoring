/**
 * 立体字：把一行字变成一个个有厚度、边上圆了一圈的实体。能掉、能弹、能站、能飞，光、影子、倒影和别的东西一样。
 *
 *   const line = createLetters(stage.three, {text: '这样呢？', family: 'title', deep: .2});
 *   const solids = line.map(({geometry}) => createSolids(stage, {geometry, ...lacquer({color: hex('#16181d')})}));
 *   line.forEach(({at: [x, y]}, i) => solids[i].place(0, [left + x*tall, y*tall, 0], [tall, tall, tall], [0, 0, 0]));   // tall 是一个字多高
 *
 * 一个字高是 1。每个字的原点在它自己的正中，转起来才对；at 是它在这一行里的正中：x 从这行左端起，y 从基线起。同一个字只造一次，几处一样的字拿到的是同一个 geometry，用 count 摆。
 * 哪款字都行：family 和 text.ts 一样，随工程带的标题字写 'title'，黑体不写。字是现场照着笔画描出来的，换文案不用另备文件。
 *
 * 好看在哪：
 *   边一定要圆一点（round），迎着光才有那一线亮，没有它就是纸板剪的。
 *   厚薄看它是什么：印出来的字、不干胶 .04，木头字、招牌字 .15 到 .25，石碑一样的 .5。
 *   站着的字让光从侧后方来，侧面和影子把厚度说清楚；正对着打光，再厚也是平的。
 * 不合适：一整段要读的话。那用 text.ts，这个一行十来个字就够了。
 */
import type * as THREE from 'three';
import {faceOf} from './text';

export type Letter = {char: string; geometry: THREE.BufferGeometry; /** 这个字的正中在这一行的哪里 */ at: [x: number, y: number]; /** 笔画实际多宽、多高 */ size: [wide: number, high: number]};
type Point = [x: number, y: number];

/** 一个字描成多少像素高。越大越圆，256 占满整屏也看不出折线 */
const FINE = 256;
/** 拐过这么多度才算一个角，两边的明暗断开；再缓的都是弧 */
const CORNER = Math.cos((32 * Math.PI) / 180);

export function createLetters(three: typeof THREE, input: {
  text: string;
  /** 和 text.ts 的一样：'title' 标题字，'serif' 宋体，不写是黑体 */ family?: string; weight?: number;
  /** 多厚，一个字高的几成 */ deep?: number;
  /** 边上圆多少，一个字高的几成。要比最细的笔画的一半小 */ round?: number;
  /** 字距，一个字高的几成 */ spacing?: number;
}): Letter[] {
  const {deep = 0.18, spacing = 0} = input, round = Math.min(input.round ?? 0.014, deep / 2);
  const side = Math.ceil(FINE * 1.5), canvas = new OffscreenCanvas(side, side), pen = canvas.getContext('2d', {willReadFrequently: true})!;
  pen.font = faceOf(input.family ?? 'sans', input.weight, FINE);
  pen.fillStyle = '#fff';
  pen.textBaseline = 'alphabetic';
  const made = new Map<string, Omit<Letter, 'at'> & {middle: Point}>(), out: Letter[] = [];
  let x = 0;
  for (const char of input.text) {
    const wide = pen.measureText(char).width / FINE;
    if (char.trim()) {
      let one = made.get(char);
      if (!one) {
        const [left, base] = [FINE * 0.25, FINE * 1.15];
        pen.clearRect(0, 0, side, side);
        pen.fillText(char, left, base);
        const ink = pen.getImageData(0, 0, side, side).data;
        const loops = outline((i, j) => ink[(j * side + i) * 4 + 3]! / 255, side).map(loop => loop.map(([i, j]): Point => [(i - left) / FINE, (base - j) / FINE]).reverse());
        const all = loops.flat(), [low, high] = [0, 1].map(k => all.reduce(([a, b], p) => [Math.min(a, p[k]!), Math.max(b, p[k]!)], [Infinity, -Infinity])) as [Point, Point];
        const middle: Point = [(low[0] + low[1]) / 2, (high[0] + high[1]) / 2];
        one = {char, middle, size: [low[1] - low[0], high[1] - high[0]], geometry: thicken(three, loops.map(loop => loop.map(([a, b]): Point => [a - middle[0], b - middle[1]])), deep, round)};
        made.set(char, one);
      }
      out.push({char, geometry: one.geometry, size: one.size, at: [x + one.middle[0], one.middle[1]]});
    }
    x += wide + spacing;
  }
  return out;
}

/** 沿着墨迹的边描一圈：半明半暗的像素里找出正好一半的地方，描出来的边比像素细得多。画布的 y 朝下，翻过来再倒着走一遍，墨就一直在左手边：外圈逆时针、里圈顺时针 */
function outline(at: (i: number, j: number) => number, side: number): Point[][] {
  const next = new Map<number, number>(), spot = new Map<number, Point>();
  const cross = (i: number, j: number, down: boolean) => {   // 两个像素之间，墨正好一半的地方
    const key = (j * side + i) * 2 + Number(down);
    if (!spot.has(key)) { const a = at(i, j), b = down ? at(i, j + 1) : at(i + 1, j), u = (0.5 - a) / (b - a); spot.set(key, down ? [i, j + u] : [i + u, j]); }
    return key;
  };
  for (let j = 0; j < side - 1; j += 1) for (let i = 0; i < side - 1; i += 1) {
    const corners = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)], kind = corners.reduce((sum, v, k) => sum + (v > 0.5 ? 1 << k : 0), 0);
    if (!kind || kind === 15) continue;
    const top = () => cross(i, j, false), right = () => cross(i + 1, j, true), foot = () => cross(i, j + 1, false), left = () => cross(i, j, true);
    const link = (from: number, to: number) => next.set(from, to);
    switch (kind) {
      case 1: link(top(), left()); break;
      case 2: link(right(), top()); break;
      case 3: link(right(), left()); break;
      case 4: link(foot(), right()); break;
      case 6: link(foot(), top()); break;
      case 7: link(foot(), left()); break;
      case 8: link(left(), foot()); break;
      case 9: link(top(), foot()); break;
      case 11: link(right(), foot()); break;
      case 12: link(left(), right()); break;
      case 13: link(top(), right()); break;
      case 14: link(left(), top()); break;
      default: {   // 两块墨只在对角碰着：中间也有墨就连起来，没有就分开
        const joined = corners.reduce((sum, v) => sum + v, 0) > 2;
        if (kind === 5) { if (joined) { link(top(), right()); link(foot(), left()); } else { link(top(), left()); link(foot(), right()); } }
        else if (joined) { link(right(), foot()); link(left(), top()); } else { link(right(), top()); link(left(), foot()); }
      }
    }
  }
  const loops: Point[][] = [];
  for (const start of [...next.keys()]) {
    if (!next.has(start)) continue;
    const loop: Point[] = [];
    for (let key: number | undefined = start; key !== undefined && next.has(key);) { loop.push(spot.get(key)!); const to: number = next.get(key)!; next.delete(key); key = to; }
    if (loop.length > 8) loops.push(fewer(loop, 0.2));
  }
  return loops;
}

/** 直的地方只留两头，弯的地方照弯多少留。off 是最多偏出去几个像素 */
function fewer(loop: Point[], off: number): Point[] {
  const far = loop.reduce((best, p, i) => Math.hypot(p[0] - loop[0]![0], p[1] - loop[0]![1]) > Math.hypot(loop[best]![0] - loop[0]![0], loop[best]![1] - loop[0]![1]) ? i : best, 0);
  const keep = new Set([0, far]), ring = [...loop, loop[0]!], left: [number, number][] = [[0, far], [far, loop.length]];
  while (left.length) {
    const [a, b] = left.pop()!, [p, q] = [ring[a]!, ring[b]!], [dx, dy] = [q[0] - p[0], q[1] - p[1]], long = Math.hypot(dx, dy) || 1;
    let [worst, most] = [-1, off];
    for (let i = a + 1; i < b; i += 1) { const away = Math.abs((ring[i]![0] - p[0]) * dy - (ring[i]![1] - p[1]) * dx) / long; if (away > most) [worst, most] = [i, away]; }
    if (worst > 0) { keep.add(worst); left.push([a, worst], [worst, b]); }
  }
  return [...keep].sort((a, b) => a - b).map(i => loop[i]!);
}

const areaOf = (loop: Point[]) => loop.reduce((sum, [x, y], i) => { const [u, v] = loop[(i + 1) % loop.length]!; return sum + x * v - u * y; }, 0) / 2;
const inside = ([x, y]: Point, loop: Point[]) => loop.reduce((odd, [a, b], i) => { const [c, d] = loop[(i + 1) % loop.length]!; return (b > y) !== (d > y) && x < ((c - a) * (y - b)) / (d - b) + a ? !odd : odd; }, false);

/** 描好的边长出厚度：侧面、圆边、前后两个面。弧上的明暗接着走，角上断开 */
function thicken(three: typeof THREE, loops: Point[][], deep: number, round: number) {
  const place: number[] = [], normal: number[] = [], faces: number[] = [], STEPS = round > 0 ? 4 : 0;
  const outer = loops.filter(loop => areaOf(loop) > 0), holes = loops.filter(loop => areaOf(loop) < 0);
  const inset = new Map<Point[], Point[]>();   // 每个点往墨里收一个单位要走到哪
  for (const loop of loops) {
    const many = loop.length, ways = loop.map(([x, y], i): Point => { const [u, v] = loop[(i + 1) % many]!, long = Math.hypot(u - x, v - y) || 1; return [(v - y) / long, (x - u) / long]; });   // 每一段朝外的方向
    const inward = loop.map((_, i): Point => { const a = ways[(i + many - 1) % many]!, b = ways[i]!, k = Math.min(1 / Math.max(1 + a[0] * b[0] + a[1] * b[1], 1e-3), 1.3); return [-(a[0] + b[0]) * k, -(a[1] + b[1]) * k]; });
    inset.set(loop, inward);
    const soft = loop.map((_, i) => { const a = ways[(i + many - 1) % many]!, b = ways[i]!; return a[0] * b[0] + a[1] * b[1] > CORNER; }), smooth = (i: number, own: Point): Point => {
      if (!soft[i]) return own;
      const a = ways[(i + many - 1) % many]!, b = ways[i]!, long = Math.hypot(a[0] + b[0], a[1] + b[1]);
      return [(a[0] + b[0]) / long, (a[1] + b[1]) / long];
    };
    // 从背面绕到正面：背面的圆边、侧面、正面的圆边
    const rings = Array.from({length: (STEPS + 1) * 2}, (_, k) => { const back = k <= STEPS, a = ((back ? STEPS - k : k - STEPS - 1) / Math.max(STEPS, 1)) * (Math.PI / 2) * Number(STEPS > 0), s = back ? -1 : 1; return {pull: round * (1 - Math.cos(a)), z: s * (deep / 2 - round + round * Math.sin(a)), out: Math.cos(a), up: s * Math.sin(a)}; });
    for (let i = 0; i < many; i += 1) {
      const j = (i + 1) % many, first = place.length / 3;
      for (const {pull, z, out, up} of rings) for (const k of [i, j]) {
        const [x, y] = loop[k]!, [dx, dy] = inward[k]!, [nx, ny] = smooth(k, ways[i]!);
        place.push(x + dx * pull, y + dy * pull, z);
        normal.push(nx * out, ny * out, up);
      }
      for (let k = 0; k < rings.length - 1; k += 1) { const a = first + k * 2; faces.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); }
    }
  }
  for (const shell of outer) {
    const own = holes.filter(hole => inside(hole[0]!, shell) && !outer.some(other => other !== shell && inside(hole[0]!, other) && inside(other[0]!, shell)));
    const flat = [shell, ...own], many = flat.reduce((sum, loop) => sum + loop.length, 0), cuts = three.ShapeUtils.triangulateShape(shell.map(p => new three.Vector2(...p)), own.map(hole => hole.map(p => new three.Vector2(...p))));
    for (const s of [1, -1]) {
      const first = place.length / 3;
      for (const loop of flat) loop.forEach(([x, y], i) => { const [dx, dy] = inset.get(loop)![i]!; place.push(x + dx * round, y + dy * round, (s * deep) / 2); normal.push(0, 0, s); });
      for (const [a, b, c] of cuts as [number, number, number][]) if (Math.max(a, b, c) < many) faces.push(first + a, first + (s > 0 ? b : c), first + (s > 0 ? c : b));
    }
  }
  const geometry = new three.BufferGeometry();
  geometry.setAttribute('position', new three.Float32BufferAttribute(place, 3));
  geometry.setAttribute('normal', new three.Float32BufferAttribute(normal, 3));
  geometry.setIndex(faces);
  return geometry;
}
