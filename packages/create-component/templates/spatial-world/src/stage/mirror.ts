/**
 * 平面倒影：把场景从镜面下方的镜像机位再画一遍，物体、字和天空都会自然映进去。
 * 水面和地面共用它。每帧只画一次，分辨率减半，波纹和磨砂会把它打散，看不出来。
 */
import type * as THREE from 'three';
import type {Air} from './air';
import {PAGE_LAYER} from './page';

export function createMirror(three: typeof THREE, air: Air, mesh: THREE.Mesh, height = 0, scale = 0.5) {
  const target = new three.WebGLRenderTarget(16, 16, {type: three.HalfFloatType});
  const camera = new three.PerspectiveCamera();
  camera.layers.enableAll(); // 光点在单独的图层，倒影里要看得到
  camera.layers.disable(PAGE_LAYER); // 贴在镜头上的字不会映在水里
  const matrix = new three.Matrix4();
  const size = new three.Vector2(960, 540);
  const eye = new three.Vector3();
  const forward = new three.Vector3();
  const up = new three.Vector3();
  let drawing = false;

  mesh.onBeforeRender = (renderer, scene, from) => {
    if (drawing) return;
    drawing = true;
    const lens = from as THREE.PerspectiveCamera;
    eye.setFromMatrixPosition(lens.matrixWorld);
    forward.set(0, 0, -1).transformDirection(lens.matrixWorld);
    up.set(0, 1, 0).transformDirection(lens.matrixWorld);
    // 把眼睛翻到镜面以下，再把左右手系翻回来
    camera.position.set(eye.x, 2 * height - eye.y, eye.z);
    camera.up.set(-up.x, up.y, -up.z);
    camera.lookAt(eye.x + forward.x, 2 * height - eye.y - forward.y, eye.z + forward.z);
    camera.projectionMatrix.copy(lens.projectionMatrix);
    camera.projectionMatrixInverse.copy(lens.projectionMatrixInverse);
    camera.updateMatrixWorld(true);
    // 世界坐标 → 倒影贴图坐标
    matrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(camera.projectionMatrix).multiply(camera.matrixWorldInverse);

    const width = Math.max(2, Math.round(size.x * scale));
    const tall = Math.max(2, Math.round(size.y * scale));
    if (target.width !== width || target.height !== tall) target.setSize(width, tall);
    const previous = {target: renderer.getRenderTarget(), tone: renderer.toneMapping};
    renderer.toneMapping = three.NoToneMapping;
    mesh.visible = false;
    air.uniforms.uMirror.value.set(1, height);
    renderer.setRenderTarget(target);
    renderer.clear();
    renderer.render(scene, camera);
    air.uniforms.uMirror.value.set(0, height);
    mesh.visible = true;
    renderer.toneMapping = previous.tone;
    renderer.setRenderTarget(previous.target);
    drawing = false;
  };

  return {
    uniforms: {uMirrorMap: {value: target.texture}, uMirrorMatrix: {value: matrix}},
    setSize: (width: number, tall: number) => size.set(width, tall),
    dispose: () => target.dispose(),
  };
}
