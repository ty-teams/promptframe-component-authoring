/**
 * 在普通画布里照平台的顺序画一帧：取样 → 机位 → 场景画进线性画布（带深度）→ 成像。
 * 只给本地预览用，作品里走 spatial.ts 的两个入口，不经过这里。
 */
import * as three from 'three';
import type {ComponentProps} from './schema';
import {createHdrPass, createSpatial} from './spatial';

export function createLocalHost(canvas: HTMLCanvasElement | undefined, width: number, height: number, initial: ComponentProps) {
  const renderer = new three.WebGLRenderer({canvas, alpha: true, antialias: true, preserveDrawingBuffer: true});
  renderer.setPixelRatio(1);
  renderer.setSize(width, height, false);
  renderer.setClearColor(0, 0);
  renderer.debug.onShaderError = (gl, _program, vertex, fragment) => {
    throw new Error([gl.getShaderInfoLog(vertex), gl.getShaderInfoLog(fragment)].filter(Boolean).join('\n'));
  };
  const scene = new three.Scene();
  const root = new three.Group();
  scene.add(root);
  const camera = new three.PerspectiveCamera(46, width / height, 0.01, 10000);
  const abort = new AbortController();
  const unavailable = async (slot: string): Promise<never> => {
    throw new Error(`这个组件不需要外部素材，却请求了 ${slot}`);
  };
  const host = {
    three, scene, root, signal: abort.signal,
    device: {
      maxAnisotropy: renderer.capabilities.getMaxAnisotropy(),
      floatColorTarget: renderer.extensions.has('EXT_color_buffer_float'),
      maxSamples: renderer.capabilities.maxSamples,
    },
    assets: {bytes: unavailable, texture: unavailable, videoTexture: unavailable, model: unavailable, font: unavailable},
  };
  const world = createSpatial(host, initial);
  const pass = createHdrPass(host, initial);

  const linear = new three.WebGLRenderTarget(width, height, {
    type: three.HalfFloatType, samples: Math.min(4, renderer.capabilities.maxSamples),
    depthTexture: new three.DepthTexture(width, height),
  });
  const output = new three.WebGLRenderTarget(width, height, {depthBuffer: false, type: three.UnsignedByteType});
  const copyMaterial = new three.ShaderMaterial({
    depthTest: false, depthWrite: false, toneMapped: false, uniforms: {source: {value: output.texture}},
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: 'uniform sampler2D source; varying vec2 vUv; void main(){ gl_FragColor = texture2D(source, vUv); }',
  });
  const copy = new three.Mesh(new three.PlaneGeometry(2, 2), copyMaterial);
  copy.frustumCulled = false;

  return {
    renderer, camera,
    draw(frame: number, fps: number, props: ComponentProps) {
      const clock = {frame, fps, worldFrame: frame, localFrame: frame, seconds: frame / fps, progress: 0, seed: 1, props, beat: null};
      world.sample(clock);
      const pose = world.cameraPose(clock);
      camera.fov = pose.verticalFovDegrees;
      camera.near = pose.near;
      camera.far = pose.far;
      camera.position.set(...pose.eye);
      camera.up.set(...pose.up);
      camera.lookAt(...pose.target);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld(true);
      world.beforeView(clock, {id: 'main', camera, width, height});
      renderer.setRenderTarget(linear);
      renderer.render(scene, camera);
      renderer.setRenderTarget(output);
      renderer.clear();
      pass.render({renderer, color: linear.texture, depth: linear.depthTexture ?? undefined, target: output, camera, width, height, clock});
      renderer.resetState();
      renderer.setRenderTarget(null);
      renderer.render(copy, camera);
    },
    dispose() {
      abort.abort();
      pass.dispose();
      world.dispose();
      linear.dispose();
      output.dispose();
      copyMaterial.dispose();
      copy.geometry.dispose();
      renderer.dispose();
    },
  };
}
