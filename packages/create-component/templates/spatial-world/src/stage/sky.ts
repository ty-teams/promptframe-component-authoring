/**
 * 背景：渐变、日轮、薄云和星星，也当棚拍和微观世界的背景用。倒影里也会画到它。
 * 要什么由片子的 air 和 lightAt 决定，这里不用改。
 */
import type * as THREE from 'three';
import {AIR_GLSL, DICE_GLSL, type Air} from './air';

/** 大朵的云盖在天空底色 c 上。水面倒映的天也用它，天上有云水里才有云。接在 AIR_GLSL 后面，要有 uNoise */
export const PUFF_GLSL = /* glsl */ `
uniform float uSkyClouds;
/** 云有多厚。贴图放得很大，先把取样点缓一缓，云边才没有一格一格的折痕 */
float puff(vec2 p){ p = p*256. + .5; vec2 i = floor(p), f = p - i; return texture2D(uNoise, (i + f*f*(3. - 2.*f) - .5)/256.).r; }
vec3 puffsOver(vec3 c, vec3 d){
  if (d.y <= .004 || uSkyClouds <= 0.) return c;
  // 朝太阳挪一小步再看一次，那边更厚，这里就是背光。
  // 太阳贴着天边时是另一种天：云压成一层，越近天边越扁，只有朝太阳那头的底边被照亮，别处沉下去，天边留一道缝
  float low = 1. - smoothstep(.08, .26, uSun.y);
  vec2 at = d.xz/(d.y + mix(.16, .05, low))*.27 + uTime*vec2(.0052, .0021);
  at += (texture2D(uNoise, at*.6).r - .5)*.05;       // 边上带一点风吹过的弯，再多就成了一缕一缕的
  float body = puff(at), ahead = puff(at + normalize(uSun.xz + 1e-5)*.021), least = .74 - .3*uSkyClouds;
  float full = smoothstep(least, least + .44, body)*smoothstep(.02*low, .12, d.y + (body - .5)*.12*low);
  float lit = clamp(.4 + (body - ahead)*1.8, 0., 1.)*mix(1., exp(-9.*d.y)*pow(max(dot(normalize(d.xz), normalize(uSun.xz + 1e-5)), 0.), 3.), low);
  vec3 bright = uSunColor*.42 + skyDown()*.5, dull = (skyDown()*.5 + uHorizon*.42)*mix(1., .3 + 1.4*body, low);
  return mix(c, mix(dull, bright, lit), full*mix(.88, .97, low));
}
`;

export function createSky(three: typeof THREE, noise: THREE.Texture, air: Air) {
  const material = new three.ShaderMaterial({
    side: three.BackSide,
    depthWrite: false,
    uniforms: {...air.uniforms, uNoise: {value: noise}},
    vertexShader: /* glsl */ `
      varying vec3 vRay;
      void main(){ vec3 p = (modelMatrix*vec4(position, 1.)).xyz; vRay = p - cameraPosition; gl_Position = projectionMatrix*viewMatrix*vec4(p, 1.); gl_Position.z = gl_Position.w; }`,
    fragmentShader: /* glsl */ `
      ${AIR_GLSL} ${DICE_GLSL}
      uniform sampler2D uNoise; varying vec3 vRay;
      ${PUFF_GLSL}
      void main(){
        vec3 d = normalize(vRay);
        vec3 c = skyColor(d);
        float toSun = max(dot(d, uSun), 0.);
        // 高空薄云：投到一个很高的平面上，越靠近天边压得越扁
        if (d.y > .0 && uAir.y > 0.) {
          vec2 uv = d.xz/(d.y + .16)*.11 + uTime*vec2(.0011, .0006);
          float veil = texture2D(uNoise, uv*vec2(1., 2.1)).r*.6 + texture2D(uNoise, uv*vec2(2.3, 5.2) + .3).g*.4;
          veil = smoothstep(.5, .86, veil)*smoothstep(.01, .12, d.y)*(1. - smoothstep(.5, .95, d.y));
          vec3 lit = uHorizon*.9 + uGlow*(.25 + 1.1*pow(toSun, 6.)) + uSunColor*.05;
          c = mix(c, lit, veil*.5*uAir.y);
        }
        c = puffsOver(c, d);
        // 日轮。边缘略软，避免锯齿
        c += uSunColor*7.*uAir.z*smoothstep(.99986, .99996, toSun)*smoothstep(-.01, .004, d.y);
        if (uAir.w > 0.) {
          vec3 cell = floor(d*210.);
          vec3 inside = fract(d*210.) - .5;
          float pick = dice(cell).x;
          c += vec3(.8, .88, 1.)*uAir.w*step(.9965, pick)*exp(-dot(inside, inside)*26.)*(.5 + .5*sin(uTime*1.3 + pick*900.))*smoothstep(.02, .3, d.y);
        }
        gl_FragColor = vec4(c, 1.);
      }`,
  });
  const geometry = new three.SphereGeometry(1900, 48, 32);
  const mesh = new three.Mesh(geometry, material);
  mesh.frustumCulled = false;
  air.backdrop(mesh);
  mesh.renderOrder = 1.5; // 排在山和水之后画：被挡住的天空就不用算了。球只有 1900 大，但深度一律写成最远（上面的 z = w），几十公里外的东西也不会被它盖住
  return {mesh, dispose() { geometry.dispose(); material.dispose(); }};
}
