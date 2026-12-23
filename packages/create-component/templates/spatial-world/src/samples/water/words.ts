/**
 * 立在世界里的字，一行小字一行大字。它是一个物体：有远近、有倒影、会被雾遮。
 * samplePoint 能取到笔画上的点，拿去当光点的起点或终点，字就是自己散开、自己聚成的。
 */
import {AIR_GLSL} from '../../stage/air';
import type {Stage, V3} from '../../stage/types';

/** 渲染环境装有 Noto CJK；后面几个是本地没有时的替补 */
const FONT = '"Noto Sans SC","Noto Sans CJK SC","Source Han Sans SC","PingFang SC","Microsoft YaHei","WenQuanYi Zen Hei",sans-serif';
/** 高和宽的比例 */
const SHAPE = 2 / 7;

export function createWords({three, noise, air}: Stage, input: {
  small: string; large: string; color: V3;
  /** 底边中点的位置 */
  at: V3;
  width: number;
  /** 绕竖轴转多少度，0 是朝 +z */
  turn?: number;
}) {
  const width = 2048;
  const height = Math.round(width * SHAPE);
  const canvas = new OffscreenCanvas(width, height);
  const pen = canvas.getContext('2d', {willReadFrequently: true})!;
  pen.fillStyle = '#000';
  pen.fillRect(0, 0, width, height);
  pen.fillStyle = '#fff';
  pen.textAlign = 'center';
  pen.textBaseline = 'alphabetic';
  /** 字太长就自动缩小，换文案时不会出界 */
  const write = (text: string, weight: number, size: number, y: number, spacing: number) => {
    pen.font = `${weight} ${size}px ${FONT}`;
    pen.letterSpacing = `${spacing}px`;
    const room = (width * 0.94) / pen.measureText(text).width;
    if (room < 1) {
      pen.font = `${weight} ${size * room}px ${FONT}`;
      pen.letterSpacing = `${spacing * room}px`;
    }
    pen.fillText(text, width / 2 + (spacing * Math.min(1, room)) / 2, y);
  };
  write(input.small, 400, 104, height * 0.3, 26);
  write(input.large, 500, 212, height * 0.8, 10);

  const pixels = pen.getImageData(0, 0, width, height).data;
  const data = new Uint8Array(width * height * 4);
  // 画布第一行在上，贴图第一行在下
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const value = pixels[((height - 1 - y) * width + x) * 4]!;
      data.fill(value, (y * width + x) * 4, (y * width + x) * 4 + 4);
    }
  }
  const texture = new three.DataTexture(data, width, height, three.RGBAFormat);
  texture.magFilter = three.LinearFilter;
  texture.minFilter = three.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;

  const material = new three.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: three.DoubleSide,
    uniforms: {
      ...air.uniforms, uText: {value: texture}, uNoise: {value: noise},
      uShow: {value: 0}, uDissolve: {value: 0}, uColor: {value: new three.Vector3(...input.color)},
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv; varying vec3 vWorld;
      void main(){ vUv = uv; vWorld = (modelMatrix*vec4(position, 1.)).xyz; gl_Position = projectionMatrix*viewMatrix*vec4(vWorld, 1.); }`,
    fragmentShader: /* glsl */ `
      ${AIR_GLSL}
      uniform sampler2D uText; uniform sampler2D uNoise; uniform float uShow; uniform float uDissolve; uniform vec3 uColor;
      varying vec2 vUv; varying vec3 vWorld;
      void main(){
        float ink = texture2D(uText, vUv).r;
        vec2 rim = smoothstep(vec2(0.), vec2(.05, .16), vUv)*smoothstep(vec2(1.), vec2(.95, .84), vUv);
        float halo = texture2D(uText, vUv, 5.5).r*rim.x*rim.y;   // 四周收掉，暗背景上才看不出方框
        float speck = texture2D(uNoise, vUv*vec2(9., 2.6)).b*.6 + texture2D(uNoise, vUv*vec2(3., .9) + uTime*.01).g*.4;
        // 从下往上浮出来，散的时候也从下往上
        float rise = smoothstep(0., .22, uShow*1.35 - vUv.y*.75 - speck*.38);
        float gone = smoothstep(0., .16, uDissolve*1.55 - vUv.y*.5 - speck*.85);
        float keep = rise*(1. - gone);
        float edge = rise*gone*(1. - gone)*4.;               // 正在散开的边缘更亮
        float alpha = clamp(ink*keep, 0., 1.);
        vec3 color = uColor*(1. + .06*sin(uTime*1.3 + vUv.x*7.)) + uSunColor*edge*1.2;
        float glow = halo*keep*.1;
        gl_FragColor = vec4(color, alpha + glow);
      }`,
  });
  const tall = input.width * SHAPE;
  const geometry = new three.PlaneGeometry(input.width, tall);
  const mesh = new three.Mesh(geometry, material);
  const turn = ((input.turn ?? 0) * Math.PI) / 180;
  mesh.position.set(input.at[0], input.at[1] + tall / 2, input.at[2]);
  mesh.rotation.y = turn;
  mesh.renderOrder = 2;

  /** 取笔画上的点（世界坐标） */
  const samplePoint = (random: () => number): V3 => {
    for (let tries = 0; tries < 400; tries += 1) {
      const x = Math.floor(random() * width);
      const y = Math.floor(random() * height);
      if (pixels[(y * width + x) * 4]! > 128) {
        const side = (x / width - 0.5) * input.width;
        return [input.at[0] + side * Math.cos(turn), input.at[1] + (1 - y / height) * tall, input.at[2] - side * Math.sin(turn)];
      }
    }
    return [...input.at];
  };

  return {
    mesh, samplePoint,
    /** show：浮出来多少；dissolve：散掉多少。都是 0 到 1 */
    update(show: number, dissolve: number) {
      material.uniforms.uShow!.value = show;
      material.uniforms.uDissolve!.value = dissolve;
      mesh.visible = show > 0.001 && dissolve < 0.999;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
      texture.dispose();
    },
  };
}
