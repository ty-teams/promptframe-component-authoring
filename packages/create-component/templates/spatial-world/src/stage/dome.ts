/**
 * 这一刻的天（连云带霞光，不含日轮），朝六面各拍一张小图。海面倒映它：波面越散，倒影取得越糊。
 * 拍的就是 air.backdrop 登记过、这会儿看得见的那片天，所以天上改了什么，水里跟着改。
 */
import type * as THREE from 'three';
import type {Stage} from './types';

export function createDome({three, air}: Pick<Stage, 'three' | 'air'>, size = 64) {
  const target = new three.WebGLCubeRenderTarget(size, {type: three.HalfFloatType, generateMipmaps: true, minFilter: three.LinearMipmapLinearFilter, depthBuffer: false});
  const rig = new three.CubeCamera(1, 4000, target), group = new three.Scene(), uniforms = {uDome: {value: target.texture}, uDomeOn: {value: 0}};
  const seen = (object: THREE.Object3D): boolean => object.visible && (!object.parent || seen(object.parent));
  let drawing = false, key = '';
  return {
    uniforms,
    /** 朝 d 看过去的天。soft 是波面有多散，0 是镜子 */
    glsl: /* glsl */ `
uniform samplerCube uDome; uniform float uDomeOn;
vec3 domeAt(vec3 d, float soft){ return uDomeOn > .5 ? textureLod(uDome, d, clamp(log2(1. + soft*${(size * 1.2).toFixed(1)}) - .4, 0., 7.)).rgb : skyColor(d); }
`,
    /** 画水面之前调一次。天没变就不重拍 */
    bake(renderer: THREE.WebGLRenderer, eye: THREE.Vector3) {
      const sky = air.backdrops.find(seen);
      uniforms.uDomeOn.value = sky ? 1 : 0;
      if (!sky || drawing) return;
      const {uTime, uSun, uSunColor, uZenith, uAir} = air.uniforms, now = [sky.id, uTime.value, ...uSun.value, ...uSunColor.value, ...uZenith.value].join();
      if (now === key) return;
      key = now;
      drawing = true;
      const previous = renderer.getRenderTarget(), {parent} = sky, disc = uAir.value.z;
      uAir.value.z = 0;   // 太阳的碎光另算，这里带着日轮会糊成一团光
      group.children = [sky];   // 临时借来画一遍，不改它原来的父子关系
      rig.position.copy(eye);
      rig.updateMatrixWorld();
      rig.update(renderer, group);
      group.children = [];
      sky.parent = parent;
      uAir.value.z = disc;
      renderer.setRenderTarget(previous);
      drawing = false;
    },
    dispose: () => target.dispose(),
  };
}
