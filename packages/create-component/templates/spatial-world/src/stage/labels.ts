/**
 * 放多大都利的短字：日历上的日子、刻度、门牌、牌面上的数。几十个短词拼在一张贴图里，存的不是字的样子，是每一点离笔画的边有多远，
 * 所以从几个像素推到满屏，边都是利的，不用换大图。长句子、标题用 text.ts。
 *
 *   const labels = createLabels(three, ['1', '2', '3', '一月'], {weight: 600});
 *   createSolids(stage, {…, uniforms: labels.uniforms, declare: labels.glsl, surface: `
 *     float ink = label(2, q, tall);  albedo = mix(albedo, vec3(.03), ink);`});
 *
 * label(第几个, q, tall)：q 以一个大写字母的高为 1，原点在这个词的左上角，往右、往下是正；tall 是这个高在画面上占几个像素。返回 0 到 1。
 * labelWide(第几个) 是这个词有多宽，也以字高为 1，要居中、靠右时用。
 */
import type * as THREE from 'three';
import {faceOf} from './text';

/** 贴图里一个大写字母多高、边两侧各记多远、一行贴图多宽，都是像素 */
const TALL = 64, REACH = 8, WIDE = 2048;
const FAR = 1e12;

/** 把每一格换成“离最近的零有多远”的平方。先竖着、再横着，每条线上都是一排抛物线取最低的那一圈 */
function measure(field: Float32Array, width: number, height: number) {
  const most = Math.max(width, height), line = new Float32Array(most), low = new Int32Array(most), from = new Float64Array(most + 1);
  const run = (first: number, step: number, count: number) => {
    let last = -1;
    for (let i = 0; i < count; i += 1) {
      const here = line[i] = field[first + i * step]!;
      if (here >= FAR) continue;
      let start = -Infinity;
      while (last >= 0) {
        const j = low[last]!;
        start = (here + i * i - line[j]! - j * j) / (2 * (i - j));
        if (start > from[last]!) break;
        last -= 1;
        start = -Infinity;
      }
      last += 1;
      low[last] = i;
      from[last] = start;
    }
    if (last < 0) return;
    for (let i = 0, k = 0; i < count; i += 1) {
      while (k < last && from[k + 1]! <= i) k += 1;
      field[first + i * step] = line[low[k]!]! + (i - low[k]!) ** 2;
    }
  };
  for (let x = 0; x < width; x += 1) run(x, width, height);
  for (let y = 0; y < height; y += 1) run(y * width, 1, width);
  return field;
}

export function createLabels(three: typeof THREE, texts: string[], {family = 'sans', weight = 600}: {family?: string; weight?: number} = {}) {
  const probe = new OffscreenCanvas(1, 1).getContext('2d')!, font = (size: number) => faceOf(family, weight, size);
  probe.font = font(200);
  const size = (200 * TALL) / probe.measureText('H').actualBoundingBoxAscent;
  probe.font = font(size);
  const over = Math.ceil(size * 0.3), row = TALL + over * 2, gap = REACH + 2;   // 汉字比大写字母高一截，上下各留一点
  let [x, y] = [gap, gap];
  const boxes = texts.map(text => {
    const wide = probe.measureText(text).width;
    if (x + wide + gap > WIDE) [x, y] = [gap, y + row + gap];
    const box = [x, y + over, wide, 0];
    x += Math.ceil(wide) + gap * 2;
    return box;
  });
  const height = y + row + gap, canvas = new OffscreenCanvas(WIDE, height), pen = canvas.getContext('2d', {willReadFrequently: true})!;
  pen.font = font(size);
  pen.fillStyle = '#fff';
  texts.forEach((text, i) => pen.fillText(text, boxes[i]![0]!, boxes[i]![1]! + TALL));
  const pixels = pen.getImageData(0, 0, WIDE, height).data, count = WIDE * height, out = new Float32Array(count), inside = new Float32Array(count);
  for (let i = 0; i < count; i += 1) {
    const much = pixels[i * 4 + 3]! / 255;   // 边上的格子只盖住一部分，多出来的那点就是离边多远，比整格数准
    out[i] = much >= 1 ? 0 : much <= 0 ? FAR : Math.max(0, 0.5 - much) ** 2;
    inside[i] = much <= 0 ? 0 : much >= 1 ? FAR : Math.max(0, much - 0.5) ** 2;
  }
  measure(out, WIDE, height);
  measure(inside, WIDE, height);
  const stored = new Uint8Array(count);
  for (let i = 0; i < count; i += 1) stored[i] = Math.round(255 * Math.min(1, Math.max(0, 0.5 + (Math.sqrt(inside[i]!) - Math.sqrt(out[i]!)) / (2 * REACH))));
  const texture = new three.DataTexture(stored, WIDE, height, three.RedFormat);
  texture.unpackAlignment = 1;
  texture.magFilter = three.LinearFilter;
  texture.minFilter = three.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  const places = new three.DataTexture(new Float32Array(boxes.flat()), boxes.length, 1, three.RGBAFormat, three.FloatType), f = (n: number) => n.toFixed(1);   // 每个词在贴图的哪一块
  places.needsUpdate = true;
  return {
    uniforms: {uLabels: {value: texture}, uLabelAt: {value: places}} as Record<string, {value: unknown}>,
    glsl: /* glsl */ `
      uniform sampler2D uLabels; uniform sampler2D uLabelAt;
      float labelWide(int i){ return texelFetch(uLabelAt, ivec2(i, 0), 0).z/${f(TALL)}; }
      float label(int i, vec2 q, float tall){
        vec4 box = texelFetch(uLabelAt, ivec2(i, 0), 0); vec2 at = q*${f(TALL)};
        if (at.x < ${f(-REACH)} || at.x > box.z + ${f(REACH)} || at.y < ${f(-over)} || at.y > ${f(TALL + over)}) return 0.;
        float far = textureLod(uLabels, (box.xy + at)/vec2(${f(WIDE)}, ${f(height)}), log2(max(${f(TALL)}/tall, 1.))).r - .5;
        far += .07*(1. - smoothstep(8., 40., tall));                    // 字小到笔画不足一个像素会发灰，描粗一点才看得清
        return clamp(far*${f(REACH * 2)}*tall/${f(TALL)} + .5, 0., 1.);
      }`,
    dispose() { texture.dispose(); places.dispose(); },
  };
}
export type Labels = ReturnType<typeof createLabels>;
