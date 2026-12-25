/**
 * 把另一组东西用另一台镜头拍成一张会动的画：世界里的屏幕、窗外的景都靠它。
 * 转场也从它开始：旧场景拍成画，新场景照常搭，剩下的只是决定这张画怎么离开。
 *
 *   const old = createPicture(stage, {haze: .02, veil: 0, disc: 0, stars: 0});
 *   const hill = createSolids(old.stage, {...});      // 画里的东西用 old.stage 建，光和空气各管各的
 *   old.add(hill.mesh);
 *   old.shoot(pose, light, t);                        // 每帧调用。用不到了就别调用，那一帧不会去画
 *   old.resize(width, height);                        // 和画面一样大，铺满时才清楚
 *
 * old.mesh 要放进 objects，它不显示，只负责先把画拍好；材质里读 old.texture（线性颜色，可以大于 1）。
 */
import type * as THREE from 'three';
import {createAir} from './air';
import type {AirSettings, CameraPose, Light, Stage} from './types';

export function createPicture(stage: Stage, settings?: AirSettings) {
  const {three} = stage;
  const air = createAir(three, settings);
  const scene = new three.Scene();
  const camera = new three.PerspectiveCamera(40, 16 / 9, 0.05, 2600);
  const target = new three.WebGLRenderTarget(16, 16, {
    type: three.HalfFloatType, samples: 4, generateMipmaps: true, minFilter: three.LinearMipmapLinearFilter, anisotropy: 8,
  });
  const geometry = new three.BufferGeometry();
  geometry.setAttribute('position', new three.BufferAttribute(new Float32Array(9), 3));
  const material = new three.MeshBasicMaterial({colorWrite: false, depthWrite: false});
  const mesh = new three.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -2000; // 最先画
  let waiting = false;
  mesh.onBeforeRender = renderer => {
    if (!waiting) return;
    waiting = false;
    const previous = renderer.getRenderTarget();
    renderer.setRenderTarget(target);
    renderer.clear();
    renderer.render(scene, camera);
    renderer.setRenderTarget(previous);
  };
  return {
    mesh, texture: target.texture,
    stage: {...stage, air} satisfies Stage,
    add(...objects: THREE.Object3D[]) { scene.add(...objects); },
    shoot(pose: CameraPose, light: Light, t: number) {
      air.update(light, t);
      camera.fov = pose.fov;
      camera.near = pose.near ?? 0.05;
      camera.far = pose.far ?? 2600;
      camera.position.set(...pose.eye);
      camera.up.set(...pose.up);
      camera.lookAt(...pose.look);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld(true);
      air.follow(camera.position);
      waiting = true;
    },
    resize(width: number, height: number) {
      camera.aspect = width / height;
      if (target.width !== width || target.height !== height) target.setSize(width, height);
    },
    dispose() {
      target.dispose();
      geometry.dispose();
      material.dispose();
    },
  };
}

/** 盖满整个画面的一层，画在世界前面。glsl 里读 vUv（画面坐标，左下角是 0），给 color 赋值；alpha 是 0 的地方露出世界 */
export function createCover({three, air}: Stage, input: {uniforms: Record<string, {value: unknown}>; declare: string; glsl: string}) {
  const geometry = new three.PlaneGeometry(2, 2);
  const material = new three.ShaderMaterial({
    uniforms: {...input.uniforms, uMirror: air.uniforms.uMirror},
    transparent: true, depthFunc: three.AlwaysDepth, // 深度写成最远，成像才不会把背后世界的阴影压到它上面
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 1., 1.); }',
    fragmentShader: /* glsl */ `
      uniform vec2 uMirror; varying vec2 vUv;
      ${input.declare}
      void main(){
        if (uMirror.x > .5) discard;   // 地面和水面的倒影里不该有它
        vec4 color = vec4(0.);
        ${input.glsl}
        if (color.a < .003) discard;
        gl_FragColor = color;
      }`,
  });
  const mesh = new three.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 1000; // 最后画
  return {mesh, dispose() { geometry.dispose(); material.dispose(); }};
}
