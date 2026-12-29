/**
 * 排版用的字：清楚、平整，颜色是多少就显示多少，不发光、不吃光。
 *
 *   const title = createText(three, {text: '标题', family: 'title', color: hex('#ffffff')});
 *   title.mesh.position.set(80, -120, 0);     // 原点是第一行的左端（align 决定左、中、右）、基线
 *   title.rise((t - 2)/1.6, (t - 9)/.6);      // 一个字接一个字从线底下升起来；第二个是往上收走。都是走到几成，早了晚了自己收住
 *   title.melt((t - 2)/1.8, (t - 9)/.8);      // 一个字接一个字由虚变实，夜里、慢的地方用
 *   title.show(1);  title.wipe(.5);           // 透明度；从左到右露出多少
 *
 * 字号不写，就是一行标题那么大；'big' 是整屏只放它一个，一个年份、一个数、两三个字；'small' 是旁边的一行小注。横屏、竖屏各有一套，数在下面的 SIZES。
 * 想要别的大小就写数字，写多少是多少。
 *
 * 标题字（family: 'title'）是随工程带的一款特粗宋体：横细竖粗、有笔锋，放大了像书名、像碑刻。文件是 public/title.woff2，幕表里的 fonts 写着它。
 * 看片的手机、电脑上不会有这款字，跟着片子走，预览和成片才一样。简体八千多字、常用繁体两千字、西文和数字都有，标点只占半个字宽。
 * 换一款：拿你的字体文件顶替它，名字不变。几款一起用：都放进 public/，fonts 里都写上，family 写各自的文件名。正文、小字用 sans，不写就是它。
 *
 * 一个单位就是一个字号单位：贴在屏幕上时放进 createPage 的 group，单位就是像素；
 * 印在世界里的东西上时，把 mesh 放进一个缩小、转好方向的 Group。
 */
import type * as THREE from 'three';
import {pageFrame} from './page';
import type {V3} from './types';

/** 现成的三档字号，按 720p 的像素。竖屏窄了一半，又是拿在手里看，同一档要再大一点；方的画面和竖屏一样宽，跟竖屏走 */
const SIZES = {wide: {title: 60, big: 120, small: 24}, narrow: {title: 72, big: 140, small: 26}};

/** 渲染环境装有 Noto CJK；后面几个是本地没有时的替补 */
const FAMILY = {
  sans: '"Noto Sans CJK SC","Noto Sans SC","Source Han Sans SC","PingFang SC","Microsoft YaHei",sans-serif',
  serif: '"Noto Serif CJK SC","Noto Serif SC","Source Han Serif SC","Songti SC","SimSun",serif',
  title: '"Noto Serif CJK SC","Noto Serif SC","Source Han Serif SC","Songti SC","SimSun",serif',   // 幕表里没写 fonts 时顶上
};

/** 片子自带的字体，文件名对上平台里的名字。spatial.ts 建世界之前填好，片子里不用管 */
let brought: Record<string, string> = {};
export function setFonts(fonts: Record<string, string>) { brought = fonts; }
/** 画布上用的字体写法。自带的字再报粗细，浏览器会自己描粗一圈，笔画就糊了 */
export function faceOf(family: string, weight: number | undefined, size: number) {
  const own = brought[family], stack = FAMILY[family as keyof typeof FAMILY] ?? `"${family}",${FAMILY.sans}`;
  return `${own ? 'normal' : weight ?? (family === 'title' ? 900 : 400)} ${size}px ${own ? `"${own}",${stack}` : stack}`;
}

/** 一个汉字算一个，后面的标点跟着它走；英文和数字按词 */
const HAN = '\\u3040-\\u30ff\\u3400-\\u9fff\\uac00-\\ud7af', WORDS = new RegExp(`[“‘（《「]*[${HAN}][，。、！？；：”’）》」…—·\\s]*|[^\\s${HAN}]+\\s*`, 'gu');

export function createText(three: typeof THREE, input: {
  /** 换行用 \n */
  text: string;
  /** 不写是一行标题的大小，'big' 整屏只放它一个，'small' 小注，或者写数字 */
  size?: number | 'big' | 'small';
  color: V3;
  weight?: number;
  /** 'sans' 黑体、'serif' 宋体、'title' 标题字，或者自带的别的字的文件名。自带的字一个文件一种粗细，写 weight 不起作用 */
  family?: keyof typeof FAMILY | (string & {});
  align?: 'left' | 'center' | 'right';
  /** 英文和数字也一个字母一个字母地出来。大数字、两三个词的短标题写 true；长句子不写，按词出好读 */
  letters?: boolean;
  /** 字距 */
  spacing?: number;
  lineHeight?: number;
  /** 最宽多少，超过就自动缩小，换文案时不会出界 */
  fit?: number;
  /** 贴图精度：画面上放得越大越要调高 */
  sharp?: number;
}) {
  const sharp = input.sharp ?? 2, page = pageFrame(), asked = input.size ?? 'title';
  const tall = typeof asked === 'number' ? asked : SIZES[page.width > page.height ? 'wide' : 'narrow'][asked];
  const align = input.align ?? 'left';
  const lines = input.text.split('\n');
  const probe = new OffscreenCanvas(1, 1).getContext('2d')!;
  const style = (pen: OffscreenCanvasRenderingContext2D, size: number) => {
    pen.font = faceOf(input.family ?? 'sans', input.weight, size);
    pen.letterSpacing = `${(input.spacing ?? 0) * sharp * (size / (tall * sharp))}px`;
    pen.fontKerning = 'normal';
  };
  style(probe, tall * sharp);
  const widest = Math.max(1, ...lines.map(line => probe.measureText(line).width));
  const shrink = Math.min(1, ((input.fit ?? Infinity) * sharp) / widest);
  const size = tall * sharp * shrink;
  const leading = size * (input.lineHeight ?? 1.25);
  const pad = Math.ceil(size * 0.25);
  const width = Math.ceil(widest * shrink) + pad * 2;
  const height = Math.ceil(size * 1.45 + leading * (lines.length - 1)) + pad;
  const baseline = size * 1.05 + pad / 2;

  const canvas = new OffscreenCanvas(width, height);
  const pen = canvas.getContext('2d', {willReadFrequently: true})!;
  style(pen, size);
  pen.fillStyle = '#fff';
  pen.textAlign = align;
  pen.textBaseline = 'alphabetic';
  const x = align === 'left' ? pad : align === 'right' ? width - pad : width / 2;
  lines.forEach((line, i) => pen.fillText(line, x, baseline + leading * i));
  const pixels = pen.getImageData(0, 0, width, height).data;
  const ink = new Uint8Array(width * height);
  // 画布第一行在上，贴图第一行在下
  for (let y = 0; y < height; y += 1) for (let i = 0; i < width; i += 1) ink[(height - 1 - y) * width + i] = pixels[(y * width + i) * 4 + 3]!;
  const texture = new three.DataTexture(ink, width, height, three.RedFormat);
  texture.unpackAlignment = 1;
  texture.magFilter = three.LinearFilter;
  texture.minFilter = three.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  texture.needsUpdate = true;

  const geometry = new three.PlaneGeometry(width / sharp, height / sharp);
  geometry.translate((width / 2 - x) / sharp, (baseline - height / 2) / sharp, 0);
  const uniforms = {uInk: {value: texture}, uColor: {value: new three.Vector3(...input.color)}, uShow: {value: 1}, uWipe: {value: 1}, uTurn: {value: new three.Vector4()}, uTall: {value: size / sharp}};
  const material = new three.ShaderMaterial({
    transparent: true, depthWrite: false, side: three.DoubleSide, uniforms,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position, 1.); }',
    fragmentShader: `uniform sampler2D uInk; uniform vec3 uColor; uniform float uShow; uniform float uWipe; varying vec2 vUv;
      void main(){ float a = texture2D(uInk, vUv).r*uShow*step(vUv.x, uWipe); if (a < .003) discard; gl_FragColor = vec4(uColor, a); }`,
  });
  /** 拆成一个字一块，各走各的。用到 rise、melt 才拆，不用的画法一点不变 */
  const part = () => {
    const words = lines.flatMap((line, i) => {
      const from = align === 'left' ? pad : align === 'right' ? width - pad - pen.measureText(line).width : (width - pen.measureText(line).width) / 2;
      const cuts = [...line.matchAll(input.letters ? /\S\s*/gu : WORDS)].map(word => word.index ?? 0), low = baseline + leading * i + size * 0.28, top = i ? low - leading : 0;
      return cuts.map((_, k) => ({low, box: [k ? from + pen.measureText(line.slice(0, cuts[k])).width : 0, top, k < cuts.length - 1 ? from + pen.measureText(line.slice(0, cuts[k + 1])).width : width, i < lines.length - 1 ? low : height]}));
    });
    const [place, on, word, box, faces]: number[][] = [[], [], [], [], []], more = size * 0.3;   // 四边多留一点，糊开才不会被切掉
    words.forEach(({low, box: [left, top, right, bottom]}, i) => {
      for (const [px, py] of [[left! - more, bottom! + more], [right! + more, bottom! + more], [left! - more, top! - more], [right! + more, top! - more]] as const) {
        place!.push((px - x) / sharp, (baseline - py) / sharp, 0);
        on!.push(px / width, 1 - py / height);
        word!.push(words.length > 1 ? i / (words.length - 1) : 0, (baseline - low) / sharp, (baseline - low + Math.max(leading, size * 1.28)) / sharp, ((left! + right!) / 2 - x) / sharp);
        box!.push(left! / width, 1 - bottom! / height, right! / width, 1 - top! / height);
      }
      faces!.push(...[0, 1, 2, 2, 1, 3].map(k => i * 4 + k));
    });
    for (const [name, values, many] of [['position', place, 3], ['uv', on, 2], ['aWord', word, 4], ['aBox', box, 4]] as const) geometry.setAttribute(name, new three.Float32BufferAttribute(values!, many));
    geometry.setIndex(faces!);
    material.vertexShader = /* glsl */ `
      attribute vec4 aWord; attribute vec4 aBox; uniform vec4 uTurn; uniform float uTall; varying vec2 vUv; varying vec4 vBox; varying vec4 vNow;   // aWord：第几个（0 到 1）、这一行的底边、顶边、这个字的正中
      float own(float u){ return clamp((u - aWord.x*uTurn.z)/(1. - uTurn.z), 0., 1.); }
      void main(){
        vUv = uv; vBox = aBox;
        float late = 1. - own(uTurn.x), gone = own(uTurn.y);
        late *= late*late*late; gone *= gone*gone;                 // 来是起步最快、到位最慢，走是越走越快
        vec3 p = position;
        if (uTurn.w < .5) { p.y += (gone - late)*1.15*uTall; vNow = vec4(0., 1., p.y - aWord.y, aWord.z - p.y); }
        else { p.xy = mix(vec2(aWord.w, aWord.y + uTall*.6), p.xy, 1. + .06*late) + vec2(late*.12*uTall, 0.); vNow = vec4(max(late, gone), (1. - late)*(1. - gone), 1., 1.); }
        gl_Position = projectionMatrix*modelViewMatrix*vec4(p, 1.);
      }`;
    material.fragmentShader = /* glsl */ `
      uniform sampler2D uInk; uniform vec3 uColor; uniform float uShow; uniform float uTall; varying vec2 vUv; varying vec4 vBox; varying vec4 vNow;   // vNow：糊几成、露几成、离这一行的底边和顶边还有多远
      void main(){
        if (min(vNow.z, vNow.w) < 0.) discard;                       // 出了这一行就看不见
        vec2 px = ${sharp.toFixed(3)}/vec2(textureSize(uInk, 0)), wide = vNow.x*.28*uTall*px;
        float a = 0., lod = log2(max(1., vNow.x*.28*uTall*${(sharp * 0.32).toFixed(3)}));
        if (vNow.x < .004) { vec2 in_ = step(vBox.xy, vUv)*step(vUv, vBox.zw); a = texture2D(uInk, vUv).r*in_.x*in_.y; }
        else for (int i = 0; i < 24; i++) {
          float turn = float(i)*2.39996; vec2 at = vUv + vec2(cos(turn), sin(turn))*sqrt((float(i) + .5)/24.)*wide, in_ = step(vBox.xy, at)*step(at, vBox.zw);
          a += textureLod(uInk, at, lod).r*in_.x*in_.y/24.;
        }
        a *= uShow*vNow.y;
        if (a < .003) discard;
        gl_FragColor = vec4(uColor, a);
      }`;
    material.needsUpdate = true;
  };
  const turn = (melt: number, come: number, go: number, spread: number) => {
    if (!geometry.getAttribute('aWord')) part();
    uniforms.uTurn.value.set(Math.min(1, Math.max(0, come)), Math.min(1, Math.max(0, go)), Math.min(0.95, spread), melt);
    mesh.visible = come > 0 && go < 1;
  };
  const mesh = new three.Mesh(geometry, material);
  mesh.frustumCulled = false;
  return {
    mesh,
    /** 排完实际多宽、多高 */
    width: (width - pad * 2) / sharp, height: (size + leading * (lines.length - 1)) / sharp,
    show(opacity: number) { uniforms.uShow.value = opacity; mesh.visible = opacity > 0.002; },
    wipe(amount: number) { uniforms.uWipe.value = amount; },
    /** 逐字升起来，再逐字往上收走。come、go 是整行走到几成，出来给 1.6 到 1.9 秒，收走 .6 秒。spread 是字和字错开多少，0 是一起动 */
    rise(come: number, go = 0, spread = 0.6) { turn(0, come, go, spread); },
    /** 逐字由虚变实，走的时候再虚掉 */
    melt(come: number, go = 0, spread = 0.6) { turn(1, come, go, spread); },
    dispose() { texture.dispose(); geometry.dispose(); material.dispose(); },
  };
}
export type Text = ReturnType<typeof createText>;
