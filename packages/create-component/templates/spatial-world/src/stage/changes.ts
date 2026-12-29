/**
 * 换画面时把两边合成一帧。镜头表里写了 into、out 才用得到，平台入口自己会接上，拍片时不用管。
 *
 * 场景每一刻只摆成一个样子。换的那一下要两边都在，另一边就拿它贴着切口的那一帧拍一张照片，只拍一次，前后几十帧接着用。
 * 照片只由时间决定，从哪一帧开始渲染都一样。没在换的帧直接交给片子自己的成像，画面和耗时都不变。
 */
import type * as THREE from 'three';
import {boardsAt} from './boards';
import {FRONT_LAYER, FRONT_NAME} from './cinema';
import {createDoors} from './doors';
import {sideOf, type Joining} from './enter';
import {less, dot} from './joins';
import {pathFor} from './timeline';
import {SWAP} from './wash';
import type {createAir} from './air';
import type {CameraPose, Look, Path, V3, World} from './types';

export type Painter = ReturnType<typeof createPainter>;
/** 把世界摆成某一刻的样子，也能顺手画进一张画布 */
export function createPainter(three: typeof THREE, {root, air, built}: {root: THREE.Object3D; air: ReturnType<typeof createAir>; built: ReturnType<World['build']>}) {
  const camera = new three.PerspectiveCamera();
  // 翻牌时，已经翻过去的那块前一幕看不见，拿一层看不见的东西挡在最前面，不用算
  const keep = {value: new three.Vector4()}, lid = new three.Mesh(new three.PlaneGeometry(2, 2), new three.ShaderMaterial({
    uniforms: {uKeep: keep}, colorWrite: false, vertexShader: 'varying vec2 vAt; void main(){ vAt = position.xy*.5 + .5; gl_Position = vec4(position.xy, -1., 1.); }',
    fragmentShader: 'varying vec2 vAt; uniform vec4 uKeep; void main(){ if (all(greaterThan(vAt, uKeep.xy)) && all(lessThan(vAt, uKeep.zw))) discard; gl_FragColor = vec4(0.); }',
  })), left = new three.Vector4();
  lid.renderOrder = -1000;
  lid.frustumCulled = lid.visible = false;
  lid.onBeforeRender = (_, __, seen) => { if (seen === camera || seen.layers.isEnabled(FRONT_LAYER)) keep.value.set(-1, -1, 2, 2); else keep.value.copy(left); lid.material.uniformsNeedUpdate = true; };   // 倒影和另一边照样整幅画
  root.add(lid);
  const place = (path: Path, t: number, height: number) => {
    const one = path.road?.openings(t).find(({flip, print, wash}) => flip ?? print ?? wash), flip = one?.flip, area = flip && boardsAt(flip, t, 16 / 9).front;
    lid.visible = Boolean(flip ?? ((one?.print && t >= one.print.hit) || (one?.wash && t >= one.wash.hit + SWAP)));   // 纸贴上来、水盖满以后，前一幕也不用算了
    left.set(area?.x ?? 2, area?.y ?? 2, area ? area.x + area.w : 2, area ? area.y + area.h : 2);
    const light = path.lightAt?.(t); // 有的片子不写
    if (light) air.update(light, t);
    air.lamps?.set(path.lampsAt?.(t) ?? []);
    built.update(path, t, height);
  };
  return {
    place,
    dispose() { root.remove(lid); lid.geometry.dispose(); lid.material.dispose(); },
    follow(seen: THREE.Camera) { air.follow(seen.position); },
    /** 还回这一刻的镜头。bare 是不要贴在画面上的字 */
    paint(path: Path, t: number, renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget, bare = false) {
      const {width, height} = target, pose = path.cameraAt(t);
      Object.assign(camera, {fov: pose.fov, near: pose.near ?? 0.05, far: pose.far ?? 2600, aspect: width / height});
      camera.position.set(...pose.eye);
      camera.up.set(...pose.up);
      camera.lookAt(...pose.look);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld(true);
      place(path, t, height);
      air.follow(camera.position);
      built.resize?.(width, height);
      const pages: THREE.Object3D[] = [];
      if (bare) root.traverseVisible(object => { if (object.userData.page) pages.push(object); });
      for (const page of pages) page.visible = false;
      const clear = renderer.autoClear;
      renderer.autoClear = true;
      renderer.setRenderTarget(target);
      renderer.render(root as THREE.Group, camera);
      renderer.autoClear = clear;
      return {camera, done() { for (const page of pages) page.visible = true; }};
    },
  };
}

const VERTEX = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';
const HEAD = /* glsl */ `varying vec2 vUv; uniform sampler2D uNow; uniform sampler2D uPhoto; uniform float uAspect; uniform float uTime;
float hash_(vec2 p){ return fract(52.9829189*fract(dot(p, vec2(.06711056, .00583715)))); }`;
/** 画面放在世界里的一块平面上：一张有白边的照片，前面的东西挡得住它，沿着镜头的移动糊开 */
const SHEET = /* glsl */ `${HEAD}
uniform sampler2D uDepth; uniform vec2 uClip; uniform mat3 uTo; uniform mat3 uWas; uniform float uDistance; uniform float uSize; uniform float uShow; uniform float uFull; uniform float uDeep; uniform float uBare;
float box(vec2 p, vec2 half_){ vec2 d = abs(p) - half_; return length(max(d, 0.)) + min(max(d.x, d.y), 0.); }
void main(){
  vec3 behind = texture2D(uNow, vUv).rgb, to = uTo*vec3(vUv*2. - 1., 1.), was = uWas*vec3(vUv*2. - 1., 1.);
  gl_FragColor = vec4(behind, 1.);
  if (to.z >= 0.) return;
  float around = dot(textureLod(uNow, vUv, 6.).rgb, vec3(.3, .59, .11));
  float lit = mix(clamp(.42 + around*1.1, .45, 1.), 1., smoothstep(.1, .8, uFull));     // 躺在暗处的照片不该自己发光
  vec2 a = to.xy/to.z, b = was.z < 0. ? was.xy/was.z : a, wide = vec2(uAspect, 1.);
  vec2 dx = dFdx(a), dy = dFdy(a);
  float fine = max(length((abs(dx) + abs(dy))*wide)*.7, 1e-5);
  vec3 sum = vec3(0.); float cover = 0.;
  for (int i = 0; i < 12; i++) {
    vec2 p = mix(b, a, (float(i) + hash_(gl_FragCoord.xy + uTime))/12.);
    float edge = clamp(.5 - box(p*wide, wide*.5 + .035*(1. - uBare))/fine, 0., 1.), inner = clamp(.5 - box(p*wide, wide*.5)/fine, 0., 1.);
    sum += mix(vec3(.93, .915, .88), textureGrad(uPhoto, p + .5, dx, dy).rgb, inner)*lit*edge;
    cover += edge;
  }
  sum /= 12.; cover /= 12.;
  float z = texture2D(uDepth, vUv).x, scene = uClip.x*uClip.y/mix(uClip.y, uClip.x, z), sheet = uDistance/to.z;
  float clear_ = uDeep > 0. ? mix(smoothstep(-.42, -.32, (scene - sheet)/uSize), 1., smoothstep(.7, 1., uFull)) : 1.;   // 压在纸笔上面，只有高出来的东西挡得住它
  float shadow = exp(-max(box((a + vec2(-.012, .02))*wide, wide*.5 + .02), 0.)*22.)*.4*(1. - uBare)*(1. - cover);
  gl_FragColor.rgb = mix(behind, behind*(1. - shadow) *(1. - cover) + sum, uShow*clear_);
}`;
/** 片子自己的成像，外面套上换画面的合成 */
export const joined = <P extends Path>(world: World<P>): ReturnType<Look<P>> => {
  const create = world.look(world);
  return (host, initial) => {
    const {three, root} = host, look = create(host, initial), doors = createDoors(three, root, look.render);
    const scene = new three.Scene(), flat = new three.OrthographicCamera(-1, 1, 1, -1, 0, 1), quad = new three.Mesh(new three.PlaneGeometry(2, 2));
    quad.frustumCulled = false;
    scene.add(quad);
    const uniforms = {
      uNow: {value: null as THREE.Texture | null}, uPhoto: {value: null as THREE.Texture | null}, uDepth: {value: null as THREE.Texture | null}, uDeep: {value: 0},
      uAspect: {value: 1}, uTime: {value: 0}, uClip: {value: new three.Vector2()}, uTo: {value: new three.Matrix3()}, uWas: {value: new three.Matrix3()},
      uDistance: {value: 0}, uSize: {value: 1}, uShow: {value: 1}, uFull: {value: 0}, uBare: {value: 0},
    };
    const material = new three.ShaderMaterial({uniforms, vertexShader: VERTEX, fragmentShader: SHEET, depthTest: false, depthWrite: false, toneMapped: false});
    const canvas = () => new three.WebGLRenderTarget(2, 2, {depthBuffer: false, generateMipmaps: true, minFilter: three.LinearMipmapLinearFilter, anisotropy: 8});
    const live = canvas(), photos = [canvas(), canvas()].map(target => ({target, key: '', used: 0}));
    let linear: THREE.WebGLRenderTarget | undefined, count = 0;

    /** 屏幕上的一点落在那幅画面的哪里，写成一个矩阵 */
    const homography = (into: THREE.Matrix3, pose: CameraPose, aspect: number, {at, face, up, size}: Joining['sheet']) => {
      const view = new three.PerspectiveCamera(pose.fov, aspect);
      view.position.set(...pose.eye);
      view.up.set(...pose.up);
      view.lookAt(...pose.look);
      const tall = Math.tan((pose.fov * Math.PI) / 360), [x, y, z] = [0, 1, 2].map(i => new three.Vector3().setFromMatrixColumn(view.matrix.compose(view.position, view.quaternion, view.scale), i));
      const rays = [x!.multiplyScalar(tall * aspect), y!.multiplyScalar(tall), z!.negate()].map(v => v.toArray() as V3);
      const right = sideOf({face, up}), from = less(pose.eye, at), deep = -dot(from, face);
      const rows = rays.map(ray => [
        (dot(from, right) * dot(ray, face) + deep * dot(ray, right)) / (size * aspect), (dot(from, up) * dot(ray, face) + deep * dot(ray, up)) / size, dot(ray, face),
      ]);
      into.set(rows[0]![0]!, rows[1]![0]!, rows[2]![0]!, rows[0]![1]!, rows[1]![1]!, rows[2]![1]!, rows[0]![2]!, rows[1]![2]!, rows[2]![2]!);
      return deep;
    };

    return {
      render(input) {
        const {renderer, target, camera, depth, width, height, clock} = input;
        const t = clock.worldFrame / clock.fps, path = pathFor(world, clock.props.beats), join = path.cameraAt(t).join;
        const painter = root.getObjectByName(FRONT_NAME)?.userData.painter as Painter | undefined;
        const openings = painter ? (path as Path).road?.openings(t) : undefined;
        if (openings?.length) return doors.render(input, path, openings, painter!);
        if (!join || !painter || join.sheet.show === 0) return look.render(input);

        const other = join.s < 0 ? join.when : join.when - 1 / clock.fps, key = `${JSON.stringify(clock.props)}/${other}/${width}x${height}`;
        let photo = photos.find(one => one.key === key);
        if (!photo) {
          photo = photos.reduce((a, b) => a.used <= b.used ? a : b);
          photo.key = key;
          linear ??= new three.WebGLRenderTarget(2, 2, {type: three.HalfFloatType, samples: 4, depthTexture: new three.DepthTexture(2, 2)});
          linear.setSize(width, height);
          photo.target.setSize(width, height);
          const shot = painter.paint(path, other, renderer, linear, true);
          const fps = clock.fps * 100;   // 快门几乎不开，照片是清楚的
          look.render({...input, color: linear.texture, depth: linear.depthTexture ?? undefined, target: photo.target, camera: shot.camera, clock: {...clock, fps, worldFrame: other * fps, seconds: other}});
          shot.done();
          painter.place(path, t, height);
          painter.follow(camera);
        }
        photo.used = count += 1;
        live.setSize(width, height);
        look.render({...input, target: live});

        const aspect = width / height, u = uniforms, {sheet} = join;
        u.uNow.value = live.texture;
        u.uPhoto.value = photo.target.texture;
        u.uAspect.value = aspect;
        u.uTime.value = clock.worldFrame % 64;
        const lens = camera as THREE.PerspectiveCamera;
        u.uDepth.value = depth ?? null;
        u.uDeep.value = depth ? 1 : 0;
        u.uClip.value.set(lens.near, lens.far);
        u.uDistance.value = homography(u.uTo.value, path.cameraAt(t), aspect, sheet);
        const was = path.cameraAt(Math.max(0, t - 0.4 / clock.fps), t);
        homography(u.uWas.value, was, aspect, was.join?.sheet ?? sheet);
        u.uSize.value = sheet.size;
        u.uShow.value = sheet.show;
        u.uFull.value = sheet.full;
        u.uBare.value = Number(sheet.bare);
        const clear = renderer.autoClear;
        renderer.autoClear = false;
        quad.material = material;
        renderer.setRenderTarget(target);
        renderer.render(scene, flat);
        renderer.autoClear = clear;
      },
      dispose() {
        look.dispose();
        doors.dispose();
        linear?.dispose();
        for (const one of [live, ...photos.map(photo => photo.target), material, quad.geometry]) one.dispose();
      },
    };
  };
};
