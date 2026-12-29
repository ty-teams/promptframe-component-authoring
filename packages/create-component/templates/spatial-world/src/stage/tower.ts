/**
 * 高塔：一条线贴着图表的底边走，忽然往上拐，冲出纸顶；纸不够，就一折一折地翻开往上接，永远抢在线头前面。镜头追着线头走，最后往下看。
 * 讲“这几年涨得有多离谱”就用它：全程一把尺子，不换刻度，不断轴，高就让它真的那么高。
 *
 *   const climb = createClimb({sheet: [53, 30], points: [[.06, .01], [.7, .4], [.72, 3.3], [.75, 13.7]], when: [[.3, 0], [3.6, 1], [4.8, 2], [8, 3]], more: 10});
 *   const tower = createTower(stage, climb, {at: [0, 2, 0], tags: [{text: '加加林 327 公里', x: .69, y: 3.2, tall: 1.6, by: 2}]});
 *   objects: [...tower.objects]    shadow.cover(...tower.solids)    tower.update(t, eye);     // eye 是镜头的位置
 *
 * points 是线上的点：[横着走到纸宽的几成, 高几张纸]，从左往右、从低往高。when 是线头第几秒走到第几个点，中间快慢自己接顺。
 * createClimb 不碰画面，排镜头、排声音都用它：
 *   climb.headAt(t)   线头在哪（塔底中间是原点），镜头跟它走：机位 = 线头 + 偏多少
 *   climb.opens       每一折第几秒翻开，拿去配声音
 *
 * 好看在哪：
 *   先让人在第一张纸上看够它贴着地走，越慢、越平，后面冲上去越吓人。最后一定低头看一眼，前面那些全在脚底下。
 *   纸翻到位要冲过头，晃两下才停；翻开以前是平着叠在上面的一摞，仰头正好看见它们一折一折打开。
 *   光和纸面只差二十来度，擦着过来：一折亮、一折暗，纸面鼓不鼓、线有多厚全看得见。对着纸正打就平了。
 *   越高天越黑，中间穿过一层云（billow.ts 的 layer）。云底下暖，云上面亮，再上去出星星。
 *   镜头先按地上的位置写，线冲出去以后改成跟着线头写，视角从 30 度慢慢开到 70 多度，见 samples/tower.ts。
 * 换成别的：债、快递、算力、粮食亩产。往下走也行，把塔倒过来当井：整座塔装进一个转 180 度的 Group。
 * 不合适：涨了两三倍的数，一张纸装得下，别硬接；要比较好几条线，也别用它。
 *
 * 多花多少：29 张纸，处理器每帧 1 毫秒上下，显卡几乎不多花。
 */
import {clamp01, curve, hex, mix, type V3} from './maths';
import {createSolids} from './solids';
import type {Stage} from './types';

/** 一折翻开要几秒；到位以后还要早多久，线头才到 */
const TAKES = 0.8, SPARE = 0.12;
/** 展平以后还留一点折过的斜度，弧度：光擦过来，一折亮一折暗 */
const CREASE = 0.085;
/** 线有多粗（半宽，米，按 30 米高的纸算），冲出第一张以后粗到几倍 */
const THICK = 0.13, THICKER = 2.6;

/** 翻开的快慢：s 是开始以后几秒。0 是叠着，1 是展平；冲过头一成，晃两下停住 */
export function unfolded(s: number, takes = TAKES) {
  if (s <= 0) return 0;
  const u = s / takes, rest = (s - takes) * 5;
  return u < 1 ? 0.55 * u * u * (3 - 2 * u) + 0.45 * u * u : 1 + 0.085 * Math.sin(2.3 * rest) * Math.exp(-0.9 * rest);
}

export type Climb = ReturnType<typeof createClimb>;
export function createClimb({sheet: [wide, high], points, when, more, every = 0.17, spare = 10}: {
  /** 一张纸的宽和高，米 */
  sheet: [number, number];
  points: [across: number, sheets: number][];
  when: [seconds: number, point: number][];
  /** 线停了以后，第几秒起接着往上翻空白的纸。不写就不翻 */
  more?: number; every?: number; spare?: number;
}) {
  // 沿着线一小步一小步量过去：x 是纸宽的几成，y 是几张纸，s 是走了多少米
  const up = curve(points.map(p => p[0]), points.map(p => p[1])), path: {x: number; y: number; s: number}[] = [{x: points[0]![0], y: points[0]![1], s: 0}], reached = [0];
  for (let i = 1, walked = 0, [px, py] = points[0]!; i < points.length; i += 1) {
    const [from, to] = [points[i - 1]![0], points[i]![0]];
    for (let j = 1; j <= 6000; j += 1) {
      const x = mix(from, to, j / 6000), y = up(x);
      walked += Math.hypot((x - px) * wide, (y - py) * high);
      [px, py] = [x, y];
      if (walked - path[path.length - 1]!.s > high * 0.02 || j === 6000) path.push({x, y, s: walked});
    }
    reached.push(walked);
  }
  const seconds = when.map(w => w[0]), reachAt = curve(seconds, when.map(w => reached[w[1]]!));
  const at = (s: number) => {
    let [low, top] = [0, path.length - 1];
    while (top - low > 1) { const mid = (low + top) >> 1; if (path[mid]!.s < s) low = mid; else top = mid; }
    const [a, b] = [path[low]!, path[top]!], u = clamp01((s - a.s) / (b.s - a.s || 1));
    return {x: mix(a.x, b.x, u), y: mix(a.y, b.y, u)};
  };
  // 第一张立着，往后两张一折。线头到这一折的底边以前，它要已经站稳
  const last = path[path.length - 1]!.y, opens: number[] = [];
  let t = seconds[0]!;
  for (let base = 1; base < last; base += 2) {
    while (t < seconds[seconds.length - 1]! && at(reachAt(t)).y < base) t += 1 / 240;
    opens.push(t - TAKES - SPARE);
  }
  if (more !== undefined) for (let i = 0; i < spare; i += 1) opens.push(more + i * every);
  return {
    sheet: [wide, high] as const, path, reached, reachAt, opens, at,
    /** 线头在哪，塔底中间是原点，z 是 0 */
    headAt(t: number): V3 { const p = at(reachAt(t)); return [(p.x - 0.5) * wide, p.y * high, 0]; },
  };
}

export type Tag = {
  text: string;
  /** 字的左边（align 写 right 就是右边）在纸宽的几成，字底下那条线在第几张纸高 */
  x: number; y: number;
  /** 字几米高 */
  tall: number; align?: 'left' | 'right';
  /** 线头走到第几个点才写出来，不写就是早就印好的 */
  by?: number;
  red?: boolean; weight?: number;
};

/** 一张纸上最多几行字 */
const MOST = 10;

export function createTower(stage: Stage, climb: Climb, {at = [0, 0, 0], tags = [], color = hex('#c22a1c'), paper = hex('#ccc4b2'), rows = 10}: {
  at?: V3; tags?: Tag[]; color?: V3; paper?: V3;
  /** 一张纸横着画几格，第五条粗一点 */
  rows?: number;
}) {
  const {three} = stage, {sheet: [wide, high], path, opens} = climb, SHEETS = 1 + opens.length * 2, unit = high / 30;
  // ------------------------------------------------------------ 每张纸此刻在哪、多斜、抖得多厉害
  const posts = Array.from({length: SHEETS}, () => ({y: 0, z: 0, lean: 0, flap: 0, cos: 1, sin: 0}));
  let shown = 1;
  const stand = (t: number) => {
    let [y, z] = [high, 0];
    shown = 1;
    Object.assign(posts[0]!, {flap: 0.04});
    opens.forEach((open, i) => {
      const s = t - open;
      if (s <= 0) return;
      shown = 3 + i * 2;
      const lean = (Math.PI / 2) * 0.985 * (1 - unfolded(s)) + CREASE, flap = 0.06 + 0.6 * clamp01(s / 0.3) * Math.exp(-Math.max(0, s - 0.6) * 2.1);
      for (const side of [1, -1]) {
        const post = posts[2 + i * 2 - (side + 1) / 2]!, [cos, sin] = [Math.cos(lean), Math.sin(lean * side)];
        Object.assign(post, {y, z, lean: lean * side, flap, cos, sin});
        y += cos * high; z += sin * high;
      }
    });
  };
  /** 第 k 张纸上的一点：站在哪、朝哪。纸不是一块板，鼓一点、抖一点，折缝那里收住 */
  const spot = new Float32Array(6);
  const onSheet = (k: number, u: number, v: number, lift: number, t: number) => {
    const {y, z, cos, sin, flap} = posts[k]!, arch = Math.sin(Math.PI * v), calm = k ? 1 : 0.5;
    const [a, b, c] = [6 * u + 2.1 * t + 1.9 * k, 13 * u - 2.7 * t + 3 * v + k, 2.9 * u + 5.3 * k];
    const f = flap * (0.6 * Math.sin(a) + 0.4 * Math.sin(b)) + calm * (0.42 * Math.sin(9.7 * k + 0.6) + 0.62 * Math.sin(c));
    const w = arch * f * unit + lift, du = (arch * unit * (flap * (3.6 * Math.cos(a) + 5.2 * Math.cos(b)) + calm * 1.8 * Math.cos(c))) / wide, dv = (unit * (Math.PI * Math.cos(Math.PI * v) * f + arch * flap * 1.2 * Math.cos(b))) / high;
    const long = 1 / Math.hypot(1, du, dv);
    spot[0] = at[0] + (u - 0.5) * wide; spot[1] = at[1] + y + cos * v * high - sin * w; spot[2] = at[2] + z + sin * v * high + cos * w;
    spot[3] = -du * long; spot[4] = (-sin - cos * dv) * long; spot[5] = (cos - sin * dv) * long;
  };

  // ------------------------------------------------------------ 印在纸上的字：排进一张贴图，一条字一小块；哪张纸的哪里印着哪一块，记在另一张小表里
  const canvas = document.createElement('canvas'), EM = 150, table = new Float32Array(MOST * 3 * SHEETS * 4), filled = new Array<number>(SHEETS).fill(0);
  const pen = canvas.getContext('2d')!, ROW = Math.ceil(EM * 1.4), face = (weight = 600) => { pen.font = `${weight} ${EM}px "Noto Serif CJK SC","Noto Serif SC","Songti SC",serif`; };
  let [left, row] = [0, 0];
  const spots = tags.map(({text, weight}) => {
    face(weight);
    const w = Math.ceil(pen.measureText(text).width) + 24;
    if (left + w > 4096) { left = 0; row += 1; }
    left += w;
    return {w, from: left - w, top: row * ROW};
  });
  const deep = (row + 1) * ROW;
  Object.assign(canvas, {width: 4096, height: deep});
  pen.fillStyle = '#000'; pen.fillRect(0, 0, 4096, deep); pen.fillStyle = '#fff';
  tags.forEach(({text, x, y, tall, align, by, red, weight}, i) => {
    const {w, from, top} = spots[i]!, k = Math.floor(y), nth = filled[k] ?? MOST;
    if (nth >= MOST) return;
    filled[k] = nth + 1;
    face(weight);
    pen.fillText(text, from + 12, top + EM * 1.08);
    const broad = ((w / EM) * tall) / wide, start = align === 'right' ? x - broad : x, foot = y - k - (0.32 * tall) / high;
    table.set([start, foot, start + broad, foot + (1.4 * tall) / high, from / 4096, 1 - (top + ROW) / deep, (from + w) / 4096, 1 - top / deep, by === undefined ? -1e3 : climb.reached[by]! - 5 * unit, red ? 1 : 0, 0, 0], (k * MOST + nth) * 12);
  });
  const picture = Object.assign(new three.CanvasTexture(canvas), {anisotropy: 16, format: three.RedFormat}), where = new three.DataTexture(table, MOST * 3, SHEETS, three.RGBAFormat, three.FloatType);
  where.needsUpdate = true;

  // ------------------------------------------------------------ 纸：每张分成小格，每帧重新摆一遍
  const own = {uTags: {value: picture}, uWhere: {value: where}, uReach: {value: 0}, uSheet: {value: new three.Vector3(wide, high, rows)}}, [NX, NY] = [18, 8], CORNERS = (NX + 1) * (NY + 1);
  const pages = (() => {
    const index: number[] = [], sheets: number[] = [];
    for (let k = 0; k < SHEETS; k += 1) for (let j = 0; j <= NY; j += 1) for (let i = 0; i <= NX; i += 1) {
      if (i < NX && j < NY) { const a = sheets.length / 3, b = a + NX + 1; index.push(a, a + 1, b, b, a + 1, b + 1); }
      sheets.push(i / NX, j / NY, k);
    }
    const geometry = new three.BufferGeometry(), position = new three.BufferAttribute(new Float32Array(sheets.length), 3), normal = new three.BufferAttribute(new Float32Array(sheets.length), 3);
    geometry.setAttribute('position', position);
    geometry.setAttribute('normal', normal);
    geometry.setAttribute('aSheet', new three.BufferAttribute(new Float32Array(sheets), 3));
    geometry.setIndex(index);
    const solids = createSolids(stage, {
      geometry, thin: true, color: paper, through: [0.3, 0.235, 0.15], roughness: 0.92, gloss: 0.5, uniforms: own, declare: /* glsl */ `
        uniform sampler2D uTags; uniform sampler2D uWhere; uniform float uReach; uniform vec3 uSheet;
        /** 这一点印着的字：x 是墨多浓，y 是不是红的 */
        vec2 written(vec2 q, int k){
          vec2 dx = dFdx(q), dy = dFdy(q);
          for (int i = 0; i < ${MOST}; i++) {
            vec4 box = texelFetch(uWhere, ivec2(i*3, k), 0); if (box.z <= box.x) break;
            vec2 u = (q - box.xy)/(box.zw - box.xy); if (any(lessThan(u, vec2(0.))) || any(greaterThan(u, vec2(1.)))) continue;
            vec4 ink = texelFetch(uWhere, ivec2(i*3 + 1, k), 0), more = texelFetch(uWhere, ivec2(i*3 + 2, k), 0); vec2 k2 = (ink.zw - ink.xy)/(box.zw - box.xy);
            return vec2(textureGrad(uTags, mix(ink.xy, ink.zw, u), dx*k2, dy*k2).r*smoothstep(0., .25, (uReach - more.x)*30./uSheet.y/5. - u.x*.75), more.y);
          }
          return vec2(0.);
        }`,
      surface: /* glsl */ `{
        float up = vSheet.y + vSheet.z, px = max(fwidth(up)*uSheet.y, 1e-4), s = uSheet.y/30., side = (.5 - abs(vSheet.x - .5))*uSheet.x;
        albedo *= .95 + .1*noiseOn(vec3(vSheet.xy*uSheet.xy, vSheet.z*7.)*.21/s, vec3(0., 0., 1.)).g - .045*fract(vSheet.z*.618);        // 纸的筋，每张深浅差一点
        float row = up*uSheet.z, off = abs(fract(row + .5) - .5)/uSheet.z*uSheet.y, bold = step(abs(mod(row + .5, 5.) - .5), .5), w = mix(.02, .045, bold)*s;
        float rule = (1. - smoothstep(w, w + px, off))*min(1., w*2./px + .08)*smoothstep(2.4*s, 2.4*s + px, side)*smoothstep(8.*s, .8*s, px);
        vec2 word = written(vSheet.xy, int(vSheet.z + .5));
        if (gl_FrontFacing) {
          albedo = mix(albedo, vec3(.2, .27, .33), rule*mix(.4, .75, bold));
          albedo = mix(albedo, mix(vec3(.05, .055, .065), vec3(.52, .035, .018), word.y), word.x);
        }
        float edge = min(vSheet.y, 1. - vSheet.y)*uSheet.y, line_ = (1. - smoothstep(.05*s, .05*s + px, edge))*min(1., .1*s/px)*step(.5, up);   // 折缝：一道压痕，两边各暗一点
        albedo *= 1. - .5*line_; albedo *= 1. - .13*exp(-edge*1.2/s)*step(.5, up);
      }`,
    });
    return {solids, update(t: number) {
      const [p, n] = [position.array as Float32Array, normal.array as Float32Array];
      for (let i = 0; i < shown * CORNERS; i += 1) {
        onSheet(sheets[i * 3 + 2]!, sheets[i * 3]!, sheets[i * 3 + 1]!, 0, t);
        p.set(spot.subarray(0, 3), i * 3); n.set(spot.subarray(3, 6), i * 3);
      }
      geometry.setDrawRange(0, shown * NX * NY * 6);
      position.needsUpdate = normal.needsUpdate = true;
    }};
  })();

  // ------------------------------------------------------------ 线：半圆的一条，真的有厚度；线头是一颗压扁的珠子
  const ROUND = 6, ribbon = new three.BufferGeometry(), spine = new three.BufferAttribute(new Float32Array(path.length * ROUND * 3), 3), facing = new three.BufferAttribute(new Float32Array(path.length * ROUND * 3), 3), joints: number[] = [];
  for (let i = 1; i < path.length; i += 1) for (let j = 1; j < ROUND; j += 1) { const a = (i - 1) * ROUND + j - 1, b = a + ROUND; joints.push(a, b, a + 1, a + 1, b, b + 1); }
  ribbon.setAttribute('position', spine);
  ribbon.setAttribute('normal', facing);
  ribbon.setIndex(joints);
  const gloss = {color, roughness: 0.32}, line = createSolids(stage, {geometry: ribbon, thin: true, ...gloss}), marks = createSolids(stage, {geometry: new three.SphereGeometry(1, 24, 14), count: climb.reached.length + 1, pick: i => [i ? 0 : 1, 0, 0, 0], ...gloss, surface: 'albedo = mix(vec3(.018, .02, .025), albedo, vPick.x); glow = albedo*.25*vPick.x;'});
  const thickAt = (y: number) => THICK * unit * mix(1, THICKER, clamp01((y - 0.9) / 3));

  return {
    solids: [pages.solids, line, marks],
    objects: [pages.solids.mesh, line.mesh, marks.mesh],
    update(t: number, eye: V3) {
      const reach = climb.reachAt(t), head = climb.at(reach), seen = (x: number, y: number) => Math.hypot(eye[0] - at[0] - (x - 0.5) * wide, eye[1] - at[1] - y * high, eye[2] - at[2]);
      stand(t);
      own.uReach.value = reach;
      const near = Math.max(1, seen(head.x, head.y));
      pages.update(t);
      const put = (x: number, y: number, lift = 0) => { const k = Math.min(shown - 1, Math.floor(y)); onSheet(k, x, y - k, lift, t); };
      const [p, n] = [spine.array as Float32Array, facing.array as Float32Array];
      let count = 0;
      for (let i = 0; i < path.length; i += 1) {
        const one = path[i]!, tip = one.s >= reach, {x, y} = tip ? head : one, next = path[Math.min(path.length - 1, i + 1)]!, prev = path[Math.max(0, i - 1)]!;
        const [ax, ay] = [(next.x - prev.x) * wide, (next.y - prev.y) * high], long = Math.hypot(ax, ay) || 1, half = Math.max(thickAt(y), seen(x, y) * 0.0016);
        put(x, y);
        const [nx, ny, nz] = [spot[3]!, spot[4]!, spot[5]!];
        for (let j = 0; j < ROUND; j += 1) {
          const a = (Math.PI * j) / (ROUND - 1), [across, out] = [Math.cos(a), Math.sin(a)], c = (i * ROUND + j) * 3, [sx, sy] = [(ay / long) * across, (-ax / long) * across];
          p[c] = spot[0]! + sx * half + nx * out * half * 0.7; p[c + 1] = spot[1]! + sy * half + ny * out * half * 0.7; p[c + 2] = spot[2]! + nz * (out * half * 0.7 + 0.01);
          n[c] = sx * 0.6 + nx * (out + 0.1); n[c + 1] = sy * 0.6 + ny * (out + 0.1); n[c + 2] = nz * (out + 0.1);
        }
        count = i;
        if (tip) break;
      }
      ribbon.setDrawRange(0, count * (ROUND - 1) * 6);
      spine.needsUpdate = facing.needsUpdate = true;
      const bead = (i: number, x: number, y: number, r: number) => { put(x, y, r * 0.2); marks.place(i, [spot[0]!, spot[1]!, spot[2]!], [r, r, r * 0.6]); };
      bead(0, head.x, head.y, Math.max(thickAt(head.y) * 2.1, near * 0.0035) * (1 + 0.05 * Math.sin(t * 2.4)));
      climb.reached.forEach((s, i) => { const {x, y} = climb.at(s); bead(i + 1, x, y, Math.max(thickAt(y) * 1.75, seen(x, y) * 0.0026) * unfolded((reach - s + unit) / (18 * unit), 0.4)); });
      marks.commit();
    },
    dispose() { for (const one of [pages.solids, line, marks, picture, where]) one.dispose(); },
  };
}
