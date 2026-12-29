/**
 * 会鼓起来的印刷纸：一张印着画和字的纸，夹在绳上、钉在墙上，受风起伏、边角翘。画里挑几样东西，能从纸面上鼓起来，像往里吹了气，从平的长成立体的。
 *
 *   const sheet = createSheet(stage, {size: [1000, 1400], pins: [[160, 0], [840, 0]], draw: pen => {…}, puffs: [{shape: BALLOON, tall: 260, seams: GORES}]});
 *   objects: [...sheet.objects]
 *   sheet.put([0, 2, 0], 1.6, [0, .2, 0]);                                   // 放在哪、几米高、怎么转
 *   sheet.blow(t, {wind: .3, belly: .2, corners: [.4, .7], puffs: [blown(t - 3)], shake: jolted(t - 2)});   // 每帧调用
 *
 * draw 和 shape 用同一套坐标：左上角 [0, 0]，size 就是宽和高，跟在画布上画画一样。shape 是一个 Path2D（在 build 里造，外面没有画布），画的时候拿它描边、填色，鼓的时候也照它鼓，两边一定对得上。
 *
 * 好看在哪：
 *   先让人把它当成一张纸读完一行字，再鼓。鼓之前纸先被风兜一下，鼓的时候冲过头再回来（blown），旁边的纸跟着起皱，印上去的线一起被撑弯。
 *   光要从侧面或者背后斜着来，和纸面差 28 度上下：鼓起来的一侧亮、一侧暗，纸薄的地方透着光。正对着照就看不出鼓了。
 *   光里再有点树叶、窗格的影子（lightAt 的 gobo），影子跟着鼓面弯过去，一眼就知道它是圆的。
 *   来风、松手、有东西撞上来的那一下，整张纸先发一阵抖（jolted），抖完才慢慢飘。鼓着的东西一直在轻轻呼吸。
 *   镜头绕到侧面去看一眼，才知道是真的立起来了。
 * 换成别的：地图上的山、课本里的心脏、菜单上的面包、日历上的一格。没有 puffs 就是一张会飘的海报。
 * 不合适：要折、要撕、要卷，用 paper.ts；图上长出能走进去的世界，用 chart.ts。
 */
import type * as THREE from 'three';
import {clamp01} from './maths';
import {createPaper} from './paper';
import type {Point} from './crease';
import type {Stage, V3} from './types';

export type Puff = {
  /** 轮廓，和 draw 同一套坐标 */ shape: Path2D;
  /** 鼓起来多高，单位和 size 一样。圆的东西写半径的七八成最像 */ tall: number;
  /** 缝线：鼓起来以后凹下去的一道道，写气球的瓣、枕头的边。不写就是光滑的 */ seams?: Path2D;
  /** 比印在纸上的轮廓撑大几成，不写 .12 */ over?: number;
};
/** 纸上最多几样东西能鼓 */
const MOST = 8;
/** 横着分几格，竖着照比例。越密边越利，300 格在 1080 Ti 上 1 毫秒 */
const ACROSS = 300;
/** 画布长边多少像素。镜头凑到只看半张纸，字还是利的 */
const SHARP = 4096;

/** 吹一口气的快慢：s 是开始吹以后几秒，takes 秒鼓到头，冲过一点，晃两下停住 */
export function blown(s: number, takes = 0.8) {
  if (s <= 0) return 0;
  const u = clamp01(s / takes), rest = Math.max(0, s - takes);
  return u < 1 ? 1.09 * u * u * (3 - 2 * u) : 1 + 0.09 * Math.cos(rest * 9) * Math.exp(-rest * 3.2);
}

/** 猛地来一下以后的那阵抖：s 是过了几秒，一秒多就没了。传给 blow 的 shake */
export const jolted = (s: number) => s <= 0 ? 0 : Math.min(1, s * 8) * Math.exp(-s * 2.6);

/** 照轮廓算出每个格子鼓多高：里面撑满气的一层皮，边上贴着纸，中间最高 */
function inflate(three: typeof THREE, [wide, high]: Point, puffs: Puff[], pins: Point[]) {
  const [nx, ny] = [ACROSS + 1, Math.round((ACROSS * high) / wide) + 1], cells = nx * ny, data = new Float32Array(cells * 4), near = new Float32Array(cells);
  const canvas = document.createElement('canvas');
  Object.assign(canvas, {width: nx, height: ny});
  const pen = canvas.getContext('2d', {willReadFrequently: true})!;
  const drawn = (paint: () => void) => {
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.clearRect(0, 0, nx, ny);
    pen.setTransform((nx - 1) / wide, 0, 0, (ny - 1) / high, 0.5, 0.5);
    paint();
    const {data} = pen.getImageData(0, 0, nx, ny);
    return Float32Array.from({length: cells}, (_, i) => data[i * 4 + 3]! / 255);
  };
  const blur = (from: Float32Array, reach: number) => {
    let now = from;
    for (const step of [1, nx, 1, nx]) {
      const next = new Float32Array(cells), [count, lines, hop] = step === 1 ? [nx, ny, nx] : [ny, nx, 1];
      for (let line = 0; line < lines; line += 1) {
        const start = line * hop;
        let sum = 0;
        for (let i = -reach; i < count; i += 1) {
          if (i + reach < count) sum += now[start + (i + reach) * step]!;
          if (i - reach - 1 >= 0) sum -= now[start + (i - reach - 1) * step]!;
          if (i >= 0) next[start + i * step] = sum / (reach * 2 + 1);
        }
      }
      now = next;
    }
    return now;
  };
  const middles = puffs.map(({shape, tall, seams}, which) => {
    const inside = drawn(() => pen.fill(shape)), skin = new Float32Array(cells);
    let [left, right, top, bottom] = [nx, 0, ny, 0];
    for (let y = 1; y < ny - 1; y += 1) for (let x = 1; x < nx - 1; x += 1) if (inside[y * nx + x]! > 0.5) [left, right, top, bottom] = [Math.min(left, x), Math.max(right, x), Math.min(top, y), Math.max(bottom, y)];
    // 撑满气的皮：每一点比四周的平均高一点点，来回扫到稳住。隔一个算一个，扫一遍顶几遍
    const span = Math.min(right - left, bottom - top), more = 2 / (1 + Math.PI / Math.max(4, span));
    for (let pass = 0; pass < span * 2.5; pass += 1) for (let y = top; y <= bottom; y += 1) for (let x = left; x <= right; x += 1) {
      const i = y * nx + x;
      if (inside[i]! > 0.5) skin[i]! += more * ((skin[i - 1]! + skin[i + 1]! + skin[i - nx]! + skin[i + nx]! + 1) / 4 - skin[i]!);
    }
    let most = 0;
    for (const v of skin) most = Math.max(most, v);
    const round = blur(skin.map(v => Math.cos((Math.PI / 2) * Math.sqrt(Math.max(0, 1 - Math.max(v, 0) / (most || 1))))), 1), around = blur(inside, Math.max(3, Math.round(span * 0.09)));
    const sewn = seams && blur(drawn(() => { pen.lineWidth = (3 * wide) / nx; pen.stroke(seams); }), 1);
    for (let i = 0; i < cells; i += 1) {
      const h = round[i]! * (1 - 0.16 * clamp01((sewn?.[i] ?? 0) * 1.6) * round[i]!);
      if (h > 0.001) data[i * 4] = (h * tall) / high;
      if (around[i]! > near[i]!) { near[i] = around[i]!; data[i * 4 + 1] = which; data[i * 4 + 2] = around[i]! * (1 - inside[i]!); }
    }
    return new three.Vector4(((left + right) / 2 / (nx - 1) - 0.5) * (wide / high), 0.5 - (top + bottom) / 2 / (ny - 1), tall / high, puffs[which]!.over ?? 0.12);
  });
  // 离钉住的地方多远，越远越由着风
  for (let y = 0; y < ny; y += 1) for (let x = 0; x < nx; x += 1) {
    const at = [(x / (nx - 1)) * wide, (y / (ny - 1)) * high] as const, far = Math.min(9, ...pins.map(([px, py]) => Math.hypot(at[0] - px, at[1] - py) / high));
    data[(y * nx + x) * 4 + 3] = clamp01(far * 1.15) ** 1.3;
  }
  return {nx, ny, data, middles};
}

const MOVE = {
  declare: /* glsl */ `
    uniform sampler2D uPuffs; uniform sampler2D uNoise; uniform vec2 uSize; uniform vec4 uMid[${MOST}]; uniform float uGrown[${MOST}]; uniform vec4 uBlow; uniform vec4 uCorner; uniform float uFree;
    /** 一角卷起来：过了折线的那部分绕着一个圆弯上去 */
    void lifted(inout vec3 p, vec2 q, vec2 corner, float angle){
      vec2 out_ = normalize(corner); float far = dot(q, out_) - (dot(corner, out_) - .36*uSize.x), r = .14; if (far <= 0. || abs(angle) < .001) return;
      float turn = min(far/r, abs(angle)), rest = far - r*turn;
      p.xy += out_*(r*sin(turn) + rest*cos(turn) - far); p.z += sign(angle)*(r*(1. - cos(turn)) + rest*sin(turn));
    }
    vec3 bent(ivec2 cell){
      ivec2 last = textureSize(uPuffs, 0) - 1; cell = clamp(cell, ivec2(0), last);
      vec4 puff = texelFetch(uPuffs, cell, 0); vec2 u = vec2(cell)/vec2(last), q = vec2(u.x - .5, .5 - u.y)*uSize; vec3 p = vec3(q, 0.);
      int id = int(puff.y + .5); vec4 mid = uMid[id]; float grown = uGrown[id], t = uBlow.x;
      float loose = mix(puff.w, smoothstep(.12, .75, length(q - uMid[0].xy)), uFree);           // 飞起来以后，提着它的是头一样鼓起来的东西
      // 风：大的一鼓一鼓，小的一道道往下走
      float gust = textureLod(uNoise, vec2(t*.09, .37) + q*.11, 0.).a - .5;
      p.z += loose*(uBlow.z*(1. - .5*u.y)*(4.*u.y*(1. - .55*u.y)) + uBlow.y*(.075*sin(q.y*5.2 + t*4.1 + q.x*1.4) + .03*sin(q.y*11. + t*7.3 - q.x*4.) + .16*gust));
      p.z += loose*uBlow.w*(.036*sin(q.x*20. - t*31.) + .018*sin(q.y*11. + t*24.));           // 发抖：又快又密
      p.x += loose*uBlow.y*.05*sin(t*1.7 + q.y*2.);
      p.y += .5*loose*(uBlow.z*.35*(.5 - q.y)*.6);                                             // 兜了风，底边就提上来一点
      lifted(p, q, vec2(-.5, -.5)*uSize, uCorner.x); lifted(p, q, vec2(.5, -.5)*uSize, uCorner.y); lifted(p, q, vec2(-.5, .5)*uSize, uCorner.z); lifted(p, q, vec2(.5, .5)*uSize, uCorner.w);
      // 鼓起来，顺带往外撑；旁边的纸被扯得起皱
      // 纸皮匀匀地铺在鼓起来的那一面上，所以越鼓中间越往外摊，边上的线才不会被拉成一条黑墙
      vec2 away = q - mid.xy; float h = puff.x*max(grown, 0.), a = atan(away.y, away.x), up = clamp(puff.x/mid.z, 0., 1.), rim = acos(up)/1.5708;
      p.xy += away*(.8*(sqrt(1. - up*up)/max(rim, .01)*step(.001, up) + .571*step(.999, up) - step(.001, up))*min(grown, 1.1) + h/mid.z*mid.w); p.z += h;
      p.z += puff.z*clamp(grown, 0., 1.2)*mid.z*.07*(sin(a*17. + 3.*sin(a*3. + float(id))) + .6*sin(a*31. + 2.*sin(a*5.)) - .3);
      return p;
    }`,
  main: /* glsl */ `{
      ivec2 cell = ivec2(vec2(aSheet.x, 1. - aSheet.y)*vec2(textureSize(uPuffs, 0) - 1) + .5);
      at = bent(cell); facing = normalize(cross(bent(cell + ivec2(1, 0)) - bent(cell - ivec2(1, 0)), bent(cell - ivec2(0, 1)) - bent(cell + ivec2(0, 1))));
    }`,
};

/** 鼓起来的东西和纸挨着的那一圈，光照不进去 */
const ROOT = {
  declare: `uniform sampler2D uPuffs; uniform vec4 uMid[${MOST}]; uniform float uGrown[${MOST}];`,
  surface: /* glsl */ `{
      vec2 q = vec2(vSheet.x, 1. - vSheet.y); vec4 puff = texture2D(uPuffs, q); int id = int(texelFetch(uPuffs, ivec2(q*vec2(textureSize(uPuffs, 0) - 1) + .5), 0).y + .5);
      float up = puff.x/uMid[id].z, grown = clamp(uGrown[id], 0., 1.);
      seen *= 1. - grown*min(.62, .95*puff.z + .4*smoothstep(.34, .02, up)*step(.004, up));
    }`,
};

export function createSheet(stage: Stage, {size, draw, puffs = [], pins = [], back = [0.93, 0.9, 0.82], through = 0.5, sun = [-0.7, 0.45, 0.45], reach = 2}: {
  /** 纸的宽和高，画画、写轮廓都用它的单位 */
  size: Point;
  /** 往纸上印东西。纸本来是白的，先铺一层纸色 */
  draw: (pen: CanvasRenderingContext2D) => void;
  puffs?: Puff[];
  /** 钉住的地方，离它越远越由着风 */
  pins?: Point[];
  back?: V3 | THREE.Texture;
  /** 背着光时透过来多少 */
  through?: number;
  /** 太阳从哪边来，和 lightAt 里写的一样，鼓起来的地方照它落影子 */
  sun?: V3;
  /** 影子要管多大一片，米 */
  reach?: number;
}) {
  const {three} = stage, [wide, high] = size, canvas = document.createElement('canvas'), times = SHARP / Math.max(wide, high);
  Object.assign(canvas, {width: Math.round(wide * times), height: Math.round(high * times)});
  const pen = canvas.getContext('2d')!;
  pen.scale(times, times);
  draw(pen);
  const picture = Object.assign(new three.CanvasTexture(canvas), {colorSpace: three.SRGBColorSpace, anisotropy: 16});

  const {nx, ny, data, middles} = inflate(three, size, puffs.slice(0, MOST), pins);
  const baked = new three.DataTexture(data, nx, ny, three.RGBAFormat, three.FloatType);
  baked.minFilter = baked.magFilter = three.LinearFilter;
  baked.needsUpdate = true;
  const flat = new three.PlaneGeometry(wide / high, 1, nx - 1, ny - 1), geometry = new three.BufferGeometry();
  geometry.setAttribute('position', flat.getAttribute('position'));
  geometry.setAttribute('normal', flat.getAttribute('normal'));
  geometry.setAttribute('aSheet', flat.getAttribute('uv'));
  geometry.setIndex(flat.getIndex());
  const uniforms = {
    uPuffs: {value: baked}, uMid: {value: Array.from({length: MOST}, (_, i) => middles[i] ?? new three.Vector4(0, 0, 1, 0))}, uGrown: {value: new Array<number>(MOST).fill(0)},
    uBlow: {value: new three.Vector4()}, uCorner: {value: new three.Vector4()}, uFree: {value: 0},
  };
  const paper = createPaper(stage, picture, {geometry, size: [wide / high, 1], back, through, lamp: sun, reach, soft: 0.03, uniforms, move: MOVE, ...ROOT});
  return {
    objects: paper.objects, matrix: paper.matrix,
    /** 放在哪、几米高、怎么转 */
    put: (at: V3, tall = 1, turn: V3 = [0, 0, 0]) => paper.put(at, tall, turn),
    /** 每帧调用。wind 是抖得多厉害，belly 是整张被风兜出去多远，corners 是左下、右下、左上、右上四个角翘多少弧度（负的往后），puffs 是每样鼓到几成，shake 是抖得多狠（用 jolted），free 是夹子松了几成 */
    blow(t: number, {wind = 0.2, belly = 0, corners = [], puffs: grown = [], shake = 0, free = 0}: {wind?: number; belly?: number; corners?: number[]; puffs?: number[]; shake?: number; free?: number}) {
      uniforms.uBlow.value.set(t, wind, belly, shake);
      uniforms.uCorner.value.set(corners[0] ?? 0, corners[1] ?? 0, corners[2] ?? 0, corners[3] ?? 0);
      uniforms.uFree.value = free;
      for (let i = 0; i < MOST; i += 1) uniforms.uGrown.value[i] = grown[i] ?? 0;
    },
    dispose() { for (const one of [paper, picture, baked, flat]) one.dispose(); },
  };
}
