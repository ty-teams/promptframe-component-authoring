/**
 * 排版用的字：清楚、平整，颜色是多少就显示多少，不发光、不吃光。
 *
 *   const title = createText(three, {text: '标题', size: 64, weight: 700, color: hex('#111111')});
 *   title.mesh.position.set(80, -120, 0);     // 原点是第一行的左端（align 决定左、中、右）、基线
 *   title.show(1);  title.wipe(.5);           // 透明度；从左到右露出多少
 *
 * 一个单位就是一个字号单位：贴在屏幕上时放进 createPage 的 group，单位就是像素；
 * 印在世界里的东西上时，把 mesh 放进一个缩小、转好方向的 Group。
 */
import type * as THREE from 'three';
import type {V3} from './types';

/** 渲染环境装有 Noto CJK；后面几个是本地没有时的替补 */
const FAMILY = {
  sans: '"Noto Sans CJK SC","Noto Sans SC","Source Han Sans SC","PingFang SC","Microsoft YaHei",sans-serif',
  serif: '"Noto Serif CJK SC","Noto Serif SC","Source Han Serif SC","Songti SC","SimSun",serif',
};

export function createText(three: typeof THREE, input: {
  /** 换行用 \n */
  text: string;
  size: number;
  color: V3;
  weight?: number;
  family?: keyof typeof FAMILY;
  align?: 'left' | 'center' | 'right';
  /** 字距 */
  spacing?: number;
  lineHeight?: number;
  /** 最宽多少，超过就自动缩小，换文案时不会出界 */
  fit?: number;
  /** 贴图精度：画面上放得越大越要调高 */
  sharp?: number;
}) {
  const sharp = input.sharp ?? 2;
  const align = input.align ?? 'left';
  const lines = input.text.split('\n');
  const probe = new OffscreenCanvas(1, 1).getContext('2d')!;
  const style = (pen: OffscreenCanvasRenderingContext2D, size: number) => {
    pen.font = `${input.weight ?? 400} ${size}px ${FAMILY[input.family ?? 'sans']}`;
    pen.letterSpacing = `${(input.spacing ?? 0) * sharp * (size / (input.size * sharp))}px`;
    pen.fontKerning = 'normal';
  };
  style(probe, input.size * sharp);
  const widest = Math.max(1, ...lines.map(line => probe.measureText(line).width));
  const shrink = Math.min(1, ((input.fit ?? Infinity) * sharp) / widest);
  const size = input.size * sharp * shrink;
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
  const uniforms = {uInk: {value: texture}, uColor: {value: new three.Vector3(...input.color)}, uShow: {value: 1}, uWipe: {value: 1}};
  const material = new three.ShaderMaterial({
    transparent: true, depthWrite: false, side: three.DoubleSide, uniforms,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position, 1.); }',
    fragmentShader: `uniform sampler2D uInk; uniform vec3 uColor; uniform float uShow; uniform float uWipe; varying vec2 vUv;
      void main(){ float a = texture2D(uInk, vUv).r*uShow*step(vUv.x, uWipe); if (a < .003) discard; gl_FragColor = vec4(uColor, a); }`,
  });
  const mesh = new three.Mesh(geometry, material);
  mesh.frustumCulled = false;
  return {
    mesh,
    /** 排完实际多宽、多高 */
    width: (width - pad * 2) / sharp, height: (size + leading * (lines.length - 1)) / sharp,
    show(opacity: number) { uniforms.uShow.value = opacity; mesh.visible = opacity > 0.002; },
    wipe(amount: number) { uniforms.uWipe.value = amount; },
    dispose() { texture.dispose(); geometry.dispose(); material.dispose(); },
  };
}
export type Text = ReturnType<typeof createText>;
