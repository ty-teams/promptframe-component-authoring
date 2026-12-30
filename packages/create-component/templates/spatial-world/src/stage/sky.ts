/**
 * 背景：渐变、日轮、薄云和星星，也当棚拍和微观世界的背景用。倒影里也会画到它。
 * 要什么由片子的 air 和 lightAt 决定，这里不用改。
 */
import type * as THREE from 'three';
import {AIR_GLSL, DICE_GLSL, type Air} from './air';
import {createClouds} from './clouds';

export function createSky(three: typeof THREE, noise: THREE.Texture, air: Air) {
  const clouds = createClouds(three, air);
  const material = new three.ShaderMaterial({
    side: three.BackSide,
    depthWrite: false,
    uniforms: {...air.uniforms, ...clouds.uniforms, uNoise: {value: noise}},
    vertexShader: /* glsl */ `
      varying vec3 vRay;
      void main(){ vec3 p = (modelMatrix*vec4(position, 1.)).xyz; vRay = p - cameraPosition; gl_Position = projectionMatrix*viewMatrix*vec4(p, 1.); gl_Position.z = gl_Position.w; }`,
    fragmentShader: /* glsl */ `
      ${AIR_GLSL} ${DICE_GLSL}
      uniform sampler2D uNoise; varying vec3 vRay;
      ${clouds.glsl}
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
        c += uSunColor*7.*uAir.z*smoothstep(.99986, .99996, toSun)*smoothstep(-.01, .004, d.y)*cloudPass;
        if (uAir.w > 0.) {
          vec3 cell = floor(d*210.);
          vec3 inside = fract(d*210.) - .5;
          float pick = dice(cell).x;
          c += vec3(.8, .88, 1.)*uAir.w*step(.9965, pick)*exp(-dot(inside, inside)*26.)*(.5 + .5*sin(uTime*1.3 + pick*900.))*smoothstep(.02, .3, d.y)*cloudPass;
        }
        gl_FragColor = vec4(c, 1.);
      }`,
  });
  const geometry = new three.SphereGeometry(1900, 48, 32);
  const mesh = new three.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.onBeforeRender = (renderer, _scene, camera) => clouds.bake(renderer, camera);
  air.backdrop(mesh);
  mesh.renderOrder = 1.5; // 排在山和水之后画：被挡住的天空就不用算了。球只有 1900 大，但深度一律写成最远（上面的 z = w），几十公里外的东西也不会被它盖住
  return {mesh, dispose() { geometry.dispose(); material.dispose(); clouds.dispose(); }};
}
