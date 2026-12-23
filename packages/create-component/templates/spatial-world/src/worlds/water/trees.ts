/**
 * 河谷两岸的针叶林。它们几乎只剩剪影，但有了树，观众才知道山有多高、水面有多宽。
 * 每棵是两片十字交叉的面，树形在片元里算出来，几千棵只要一次绘制。
 */
import type * as THREE from 'three';
import {AIR_GLSL, type Air} from '../../stage/air';
import {GROWTH_GLSL, type createContour} from './contour';
import type {Terrain} from './terrain';
import {seededRandom} from '../../stage/maths';
import {riverX} from './river';

export function createTrees(three: typeof THREE, terrain: Terrain, air: Air, contour: ReturnType<typeof createContour>, seed: number) {
  const random = seededRandom(seed);
  const places: number[] = [];
  const traits: number[] = [];
  for (let tries = 0; tries < 90000 && places.length < 9000 * 3; tries += 1) {
    const d = -12 + random() * 56;
    const side = random() < 0.5 ? -1 : 1;
    const reach = 0.7 + 15 * Math.pow(random(), 1.7);
    const x = (d > 0 ? riverX(d) : 0) + side * reach;
    const z = -d;
    const y = terrain.heightAt(x, z);
    if (y < 0.12 || y > 4.2) continue;
    const slope = Math.hypot(terrain.heightAt(x + 0.2, z) - y, terrain.heightAt(x, z + 0.2) - y) / 0.2;
    if (slope > 1.05) continue;
    // 成片地长，留出林间空地
    const grove = Math.sin(x * 0.9 + 2 * Math.sin(z * 0.5)) + Math.sin(z * 0.8 + 1.7 * Math.sin(x * 0.6));
    if (grove < -0.35 + random() * 0.8) continue;
    places.push(x, y - 0.02, z);
    traits.push(0.13 + 0.2 * random() ** 1.6, random(), random() * Math.PI);
  }

  const geometry = new three.InstancedBufferGeometry();
  geometry.setAttribute('position', new three.BufferAttribute(new Float32Array([
    -1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0, 0, 0, -1, 0, 0, 1, 0, 1, 1, 0, 1, -1,
  ]), 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
  geometry.setAttribute('aPlace', new three.InstancedBufferAttribute(new Float32Array(places), 3));
  geometry.setAttribute('aTrait', new three.InstancedBufferAttribute(new Float32Array(traits), 3));
  geometry.instanceCount = places.length / 3;

  const material = new three.ShaderMaterial({
    side: three.DoubleSide,
    uniforms: {...air.uniforms, ...contour.uniforms},
    vertexShader: /* glsl */ `
      ${GROWTH_GLSL}
      uniform float uMaterial; attribute vec3 aPlace; attribute vec3 aTrait;
      varying vec2 vLeaf; varying vec3 vWorld; varying float vTone;
      void main(){
        float d = length(aPlace.xz);
        float grown = risen(d);
        float shown = smoothstep(.45, 1., clamp((uMaterial - d)/(6. + d*.5), 0., 1.));   // 地面显出草色之后树才冒头
        float c = cos(aTrait.z), s = sin(aTrait.z);
        vec3 p = position*vec3(aTrait.x*.24, aTrait.x*shown, aTrait.x*.24);
        p.xz = mat2(c, -s, s, c)*p.xz;
        vLeaf = vec2(position.x + position.z, position.y);
        vTone = aTrait.y;
        vWorld = p + vec3(aPlace.x, aPlace.y*grown, aPlace.z);
        gl_Position = projectionMatrix*viewMatrix*vec4(vWorld, 1.);
      }`,
    fragmentShader: /* glsl */ `
      ${AIR_GLSL}
      varying vec2 vLeaf; varying vec3 vWorld; varying float vTone;
      void main(){
        // 一层层往上收窄的枝叶
        float y = vLeaf.y;
        float layer = fract(y*7. + vTone);
        float half_ = (1. - y)*(.62 + .38*(1. - layer)) + .03;
        if (abs(vLeaf.x) > half_*.95 || y < .02 && abs(vLeaf.x) > .1) discard;
        vec3 view = normalize(cameraPosition - vWorld);
        float through = pow(max(dot(-view, uSun), 0.), 6.);
        vec3 color = mix(vec3(.008, .016, .013), vec3(.02, .03, .016), vTone)*(.5 + y);
        color = color*(uZenith*4. + uHorizon*1.6) + uSunColor*through*.018*smoothstep(.3, 1., abs(vLeaf.x)/half_);
        gl_FragColor = vec4(throughAir(color, cameraPosition, vWorld), 1.);
      }`,
  });
  const mesh = new three.Mesh(geometry, material);
  mesh.frustumCulled = false;
  return {mesh, dispose() { geometry.dispose(); material.dispose(); }};
}
