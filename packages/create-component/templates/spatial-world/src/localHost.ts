/**
 * 在普通画布里照平台的顺序画一帧：取样 → 机位 → 场景画进线性画布（带深度）→ 成像。
 * 只给本地预览用，作品里走 spatial.ts 的两个入口，不经过这里。
 */
import * as three from 'three';
import type {ComponentProps} from './schema';
import {createHdrPass, createSpatial} from './spatial';
import {slotsOf} from './stage/slots';
import {world as film} from './world';

/** fileOf 把 public/ 里的文件名变成能读的地址。kept 是上一次留下的画笔：接着用它，编好的着色器不用重来 */
export async function createLocalHost(canvas: HTMLCanvasElement | undefined, width: number, height: number, initial: ComponentProps, fileOf = (file: string) => `/${file}`, kept?: three.WebGLRenderer) {
  const renderer = kept ?? new three.WebGLRenderer({canvas, alpha: true, antialias: true, preserveDrawingBuffer: true});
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

  // 图片和视频从 public/ 里读，朝向、颜色和取帧时间照平台的做法。读不到就用一块灰顶着，和平台的占位一样不让画面停掉
  const owned: (() => void)[] = [];
  const seeks: ((seconds: number) => Promise<void>)[] = [];
  const flip = {imageOrientation: 'flipY', colorSpaceConversion: 'none'} as const;
  const textureOf = (image?: ImageBitmap) => {
    const map = image ? new three.Texture(image) : new three.DataTexture(new Uint8Array([200, 203, 207, 255]), 1, 1);
    map.flipY = false;
    map.colorSpace = three.SRGBColorSpace;
    map.needsUpdate = true;
    owned.push(() => { map.dispose(); image?.close(); });
    return map;
  };
  const missing = (file: string) => {
    console.warn(`public/${file} 读不到，先用灰色代替`);
    return textureOf();
  };
  const texture = async (slot: string) => {
    const file = slotsOf(film.pictures)[slot] ?? await unavailable(slot);
    const image = document.createElement('img');
    image.src = fileOf(file);
    try {
      await image.decode();
      return textureOf(await createImageBitmap(image, flip));
    } catch {
      return missing(file);
    }
  };
  const videoTexture = async (slot: string) => {
    const file = slotsOf(film.clips)[slot] ?? await unavailable(slot);
    const video = document.createElement('video');
    const reach = (event: 'loadeddata' | 'seeked') => new Promise<void>((done, fail) => {
      video.addEventListener(event, () => done(), {once: true});
      video.addEventListener('error', () => fail(new Error(file)), {once: true});
    });
    video.muted = true;
    video.preload = 'auto';
    try {
      const loaded = reach('loadeddata');
      video.src = fileOf(file);
      await loaded;
      const map = textureOf(await createImageBitmap(video, flip));
      map.generateMipmaps = false;
      map.minFilter = three.LinearFilter;
      seeks.push(async seconds => {
        const sought = reach('seeked');
        video.currentTime = Math.min(seconds + 0.001, video.duration - 0.001); // 播完停在最后一帧
        await sought;
        (map.image as ImageBitmap).close();
        map.image = await createImageBitmap(video, flip);
        map.needsUpdate = true;
      });
      owned.push(() => { (map.image as ImageBitmap).close(); video.removeAttribute('src'); video.load(); });
      return map;
    } catch {
      return missing(file);
    }
  };
  // 模型往往就是主角，读不到不能拿灰块混过去，直接说清楚
  const bytes = async (slot: string) => await new three.FileLoader().setResponseType('arraybuffer')
    .loadAsync(fileOf(slotsOf(film.models)[slot] ?? await unavailable(slot))) as ArrayBuffer;
  const model = async (slot: string): Promise<never> => {
    const file = slotsOf(film.models)[slot] ?? await unavailable(slot);
    throw new Error(`public/${file} 读不到：world.models 里写了它，public/ 里却没有。把文件放进 public/，或把名字改成一样，大小写也要对上。`);
  };

  const font = async (slot: string) => {
    const file = slotsOf(film.fonts)[slot] ?? await unavailable(slot);
    try {
      const face = await new FontFace(slot, `url("${fileOf(file)}")`).load();
      document.fonts.add(face);
      owned.push(() => { document.fonts.delete(face); });
      return face;
    } catch {
      throw new Error(`public/${file} 读不到：world.fonts 里写了它，public/ 里却没有，或者不是字体文件。`);
    }
  };

  const host = {
    three, scene, root, signal: abort.signal, onDemand: true,
    device: {
      maxAnisotropy: renderer.capabilities.getMaxAnisotropy(),
      floatColorTarget: renderer.extensions.has('EXT_color_buffer_float'),
      maxSamples: renderer.capabilities.maxSamples,
    },
    assets: {bytes, texture, videoTexture, model, font},
  };
  const world = await createSpatial(host, initial);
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

  /** 换个尺寸接着画，不用重搭 */
  const resize = (wide: number, tall: number) => {
    [width, height] = [wide, tall];
    renderer.setSize(width, height, false);
    linear.setSize(width, height);
    output.setSize(width, height);
    camera.aspect = width / height;
  };
  const paint = (frame: number, fps: number, props: ComponentProps) => {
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
  };

  let queue = Promise.resolve();
  return {
    renderer, camera, resize,
    /** 没有视频时当场画完；有视频时等它对到这一帧，返回的 Promise 结束才算画好 */
    draw(frame: number, fps: number, props: ComponentProps): Promise<void> {
      if (!seeks.length) {
        paint(frame, fps, props);
        return Promise.resolve();
      }
      return queue = queue.then(async () => {
        await Promise.all(seeks.map(seek => seek(frame / fps)));
        if (!abort.signal.aborted) paint(frame, fps, props);
      });
    },
    /** keep 是把画笔留给下一次 */
    dispose(keep = false) {
      abort.abort();
      pass.dispose();
      world.dispose();
      linear.dispose();
      output.dispose();
      copyMaterial.dispose();
      copy.geometry.dispose();
      for (const release of owned) release();
      if (!keep) renderer.dispose();
    },
  };
}
