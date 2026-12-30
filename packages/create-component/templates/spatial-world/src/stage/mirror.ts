/**
 * 平面倒影：把场景从镜面下方的镜像机位再画一遍，物体、字和天空都会自然映进去。
 * 水面和地面共用它。每帧只画一次，分辨率减半，波纹和磨砂会把它打散，看不出来。
 */
import type * as THREE from 'three';
import type {Air} from './air';
import {PAGE_LAYER} from './page';

/** 倒影里每一点有多远：红是一米分之几，绿是有没有东西。和倒影一样一级比一级糊，倒影取多糊，远近就按多大一片来量，两样才对得上 */
function createGauge(three: typeof THREE, deep: THREE.Texture, back: THREE.Matrix4, eye: THREE.Vector3) {
  const target = new three.WebGLRenderTarget(16, 16, {type: three.HalfFloatType, format: three.RGFormat, generateMipmaps: true, minFilter: three.LinearMipmapLinearFilter, depthBuffer: false});
  const material = new three.ShaderMaterial({
    uniforms: {uDeep: {value: deep}, uBack: {value: back}, uEye: {value: eye}}, depthTest: false, depthWrite: false,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = position.xy*.5 + .5; gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: 'uniform sampler2D uDeep; uniform mat4 uBack; uniform vec3 uEye; varying vec2 vUv; void main(){ float d = texture2D(uDeep, vUv).r; vec4 p = uBack*vec4(vUv, d, 1.); gl_FragColor = d < 1. ? vec4(1./distance(p.xyz/p.w, uEye), 1., 0., 1.) : vec4(0.); }',
  });
  const quad = new three.Mesh(new three.PlaneGeometry(2, 2), material), scene = new three.Scene(), camera = new three.Camera();
  quad.frustumCulled = false;
  scene.add(quad);
  return {
    texture: target.texture,
    draw(renderer: THREE.WebGLRenderer, width: number, tall: number) {
      if (target.width !== width || target.height !== tall) target.setSize(width, tall);
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
    },
    dispose() { target.dispose(); material.dispose(); quad.geometry.dispose(); },
  };
}

/** 只加亮、不挡东西的（光柱、光晕、灯火、航线）：画倒影时只留下亮，不算“这里有东西”，不然水里那一块会当成黑的。返回的函数把它们还原 */
function lightOnly(three: typeof THREE, scene: THREE.Object3D) {
  const were = new Map<THREE.Material, Partial<THREE.Material>>();
  scene.traverseVisible(one => {
    for (const skin of [(one as THREE.Mesh).material ?? []].flat()) {
      const {blending, blendSrc, blendDst, blendSrcAlpha, blendDstAlpha} = skin, plain = blending === three.AdditiveBlending;
      if (were.has(skin) || !(plain || (blending === three.CustomBlending && blendDst === three.OneFactor))) continue;
      were.set(skin, {blending, blendSrc, blendDst, blendSrcAlpha, blendDstAlpha});
      Object.assign(skin, {blending: three.CustomBlending, blendSrc: plain ? (skin.premultipliedAlpha ? three.OneFactor : three.SrcAlphaFactor) : blendSrc, blendDst: three.OneFactor, blendSrcAlpha: three.ZeroFactor, blendDstAlpha: three.OneFactor});
    }
  });
  return () => were.forEach((was, skin) => Object.assign(skin, was));
}

/** afloat 给起伏的海面用：天不画进来（海面另有办法倒映天），东西没进水里这么深还照画，每一点另记下有多远。海面自己决定什么时候调 draw */
export function createMirror(three: typeof THREE, air: Air, mesh: THREE.Mesh, height = 0, scale = 0.5, afloat?: number) {
  const target = new three.WebGLRenderTarget(16, 16, {type: three.HalfFloatType, ...(afloat === undefined ? {} : {generateMipmaps: true, minFilter: three.LinearMipmapLinearFilter, depthTexture: new three.DepthTexture(16, 16)})});
  const camera = new three.PerspectiveCamera();
  if (afloat === undefined) camera.layers.enableAll(); // 光点在单独的图层，倒影里要看得到
  camera.layers.disable(PAGE_LAYER); // 贴在镜头上的字不会映在水里
  const matrix = new three.Matrix4();
  const size = new three.Vector2(960, 540);
  const eye = new three.Vector3();
  const forward = new three.Vector3();
  const up = new three.Vector3();
  const [back, ink] = [new three.Matrix4(), new three.Color()];
  const gauge = target.depthTexture ? createGauge(three, target.depthTexture, back, camera.position) : undefined;
  let drawing = false;

  const draw = (renderer: THREE.WebGLRenderer, scene: THREE.Object3D, from: THREE.Camera) => {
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
    let wide = 1;
    if (afloat !== undefined) {
      const [e, turn] = [camera.projectionMatrix.elements, camera.matrixWorldInverse.elements], edge = (x: number) => (e[5]! * (turn[6]! - (turn[4]! * (x + e[8]!)) / e[0]!)) / turn[5]! - e[9]!;
      // 浪面往两边一歪，照见的就在画面外头了，所以左右各多照一圈。镜头越长，同样一歪偏出去越多，这一圈越宽
      wide = Math.min(1.5, 1 + 0.07 * e[0]!); e[0]! /= wide; e[8]! /= wide;
      // 翻过去的画面里，天边以下全是空的。把这一截挪上去照更高的地方：浪面一歪，看见的比平水面高得多
      e[9]! += turn[5]! > 0.5 ? Math.max(0, Math.min(edge(-1), edge(1)) + 0.9) : 0;
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    }
    // 世界坐标 → 倒影贴图坐标
    matrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(camera.projectionMatrix).multiply(camera.matrixWorldInverse);
    back.copy(matrix).invert();

    const width = Math.max(2, Math.round(size.x * scale * wide));
    const tall = Math.max(2, Math.round(size.y * scale));
    if (target.width !== width || target.height !== tall) target.setSize(width, tall);
    const previous = {target: renderer.getRenderTarget(), tone: renderer.toneMapping};
    renderer.toneMapping = three.NoToneMapping;
    mesh.visible = false;
    air.uniforms.uMirror.value.set(1, height - (afloat ?? 0));
    renderer.setRenderTarget(target);
    const skies = afloat === undefined ? [] : air.backdrops.filter(one => one.visible), alpha = renderer.getClearAlpha();
    if (afloat !== undefined) renderer.setClearColor(renderer.getClearColor(ink), 0);   // 没画到东西的地方要空着
    for (const one of skies) one.visible = false;
    const restore = afloat === undefined ? undefined : lightOnly(three, scene);
    renderer.clear();
    renderer.render(scene, camera);
    restore?.();
    for (const one of skies) one.visible = true;
    if (afloat !== undefined) renderer.setClearColor(ink, alpha);
    air.uniforms.uMirror.value.set(0, height);
    mesh.visible = true;
    gauge?.draw(renderer, width, tall);
    renderer.toneMapping = previous.tone;
    renderer.setRenderTarget(previous.target);
    drawing = false;
  };
  if (afloat === undefined) mesh.onBeforeRender = draw;

  return {
    draw,
    uniforms: {uMirrorMap: {value: target.texture}, uMirrorMatrix: {value: matrix}, ...(gauge ? {uMirrorFar: {value: gauge.texture}} : {})},
    setSize: (width: number, tall: number) => size.set(width, tall),
    dispose() { target.dispose(); gauge?.dispose(); },
  };
}
