/**
 * 露着门的那几帧怎么合成一张，平台入口自己会接上，拍片时不用管。门怎么写看 road.ts。
 *
 * 门里那一边每一帧都现画：摆成它那边的样子，用同一个镜头照一张，带着它自己的光、云、虚实和调色，再按门的形状露出来。
 * 只画门占住的那一块。门里还看得见门，就再往里画，最多三层。没露着门的帧不经过这里，画面和耗时都不变。
 */
import type * as THREE from 'three';
import {boardsAt, createBoards} from './boards';
import type {Painter} from './changes';
import {cropTo, FRONT_LAYER} from './cinema';
import {less} from './joins';
import {layPages} from './page';
import type {Area, Opening} from './road';
import {createPrint} from './print';
import {createSlam, fallingAt} from './slam';
import type {Look, Path} from './types';
import {createWash, SWAP} from './wash';

type Input = Parameters<Awaited<ReturnType<ReturnType<Look<Path>>>>['render']>[0];
type Render = (input: Input & {area?: Area; bare?: boolean}) => void;

const GLSL = /* glsl */ `varying vec2 vUv; uniform sampler2D uNow; uniform sampler2D uRaw; uniform sampler2D uDepth; uniform sampler2D uPage; uniform vec2 uClip; uniform vec2 uPixel; uniform float uDeep; uniform float uPaged;
uniform sampler2D uFar0; uniform sampler2D uFar1; uniform int uCount; uniform vec3 uAt[2]; uniform vec3 uX[2]; uniform vec3 uY[2]; uniform float uShow[2]; uniform vec4 uKind[2]; uniform vec4 uDrops[8]; uniform float uWaves[2];   // 圆的（小数是边有多软）、自己画的、没有形状的（2 是亮处先换，3 是一条线的右边，uShow 是线在横向几成处）、门多高
uniform float uWind; uniform vec3 uAhead; uniform vec3 uAcross; uniform vec3 uAbove; uniform mat4 uBefore;
vec3 rayOf(vec2 uv){ return uAhead + uAcross*(uv.x*2. - 1.) + uAbove*(uv.y*2. - 1.); }
float farAt(vec2 uv){ float z = texture2D(uDepth, uv).x; return uClip.x*uClip.y/mix(uClip.y, uClip.x, z); }
/** 这条视线落在门的哪里，边上是 1；z 是离镜头多深，背对着或者在身后是负的 */
vec3 onDoor(int i, vec3 ray){
  vec3 n = cross(uX[i], uY[i]); float face = dot(ray, n), h = abs(face) < 1e-9 ? -1. : dot(uAt[i], n)/face;
  vec3 q = ray*h - uAt[i];
  return vec3(dot(q, uX[i])/dot(uX[i], uX[i]), dot(q, uY[i])/dot(uY[i], uY[i]), face < 0. ? h : -1.);
}
/** 门露出来几成：沿着镜头这一下走过的路取十二点，边上跟着糊，不动时也没有锯齿 */
float seen(int i){
  if (uKind[i].z > .5) return 1.;
  float soft = fract(uKind[i].x);
  vec3 ray = rayOf(vUv), at = onDoor(i, ray); float deep = uKind[i].y > .5 || at.z <= 0. ? farAt(vUv) : at.z;
  vec4 was = uBefore*vec4(ray*deep, 1.); vec2 go = was.w > 0. ? vUv - (was.xy/was.w*.5 + .5) : vec2(0.);
  go *= min(1., .045/max(length(go), 1e-5));
  float sum = 0.;
  for (int k = 0; k < 12; k++) {
    float s = (float(k) + .5)/12.; vec2 uv = vUv - go*(s - .5) + (vec2(s, fract(float(k)*.618 + .5)) - .5)*uPixel;
    if (uKind[i].y > .5) { sum += 1. - clamp(texture2D(uRaw, uv).a, 0., 1.); continue; }
    vec3 p = onDoor(i, rayOf(uv)); if (p.z <= 0.) continue;
    float edge = uKind[i].x > .5 ? length(p.xy) : max(abs(p.x), abs(p.y));
    sum += (soft > 0. ? 1. - smoothstep(1. - soft, 1., edge) : step(edge, 1.))*(uDeep > .5 ? step(p.z*.997 - uKind[i].w*.004, farAt(uv)) : 1.);   // 前面有东西就挡住
  }
  return sum/12.;
}
/** 整幅化过去时，亮的地方先换过来，暗的跟上：两边的光接着光，不是两张画叠在一起 */
float show(int i, vec3 a, vec3 b){
  if (uKind[i].z > 2.5) return clamp((vUv.x - uShow[i])/uPixel.x + .5, 0., 1.);
  if (uKind[i].z < 1.5) return seen(i)*uShow[i];
  float light = clamp(dot(max(a, b), vec3(.3, .55, .15))*1.25, 0., 1.);
  return smoothstep(0., 1., (uShow[i]*1.7 - (1. - light))/.7);
}
/** 门是水面：波纹有坡度，照出来的东西就偏一点。视线照坡度掰弯，再落回画面上去取；z 是这一处朝着光还是背着光 */
vec3 wavy(int i){
  vec3 ray = rayOf(vUv), p = onDoor(i, ray); if (uWaves[i] <= 0. || p.z <= 0.) return vec3(vUv, 0.);
  vec2 wide = vec2(length(uX[i]), length(uY[i])), q = p.xy*wide/wide.y;
  vec2 slope = .0035*vec2(sin(q.x*9. + q.y*5. + uWind*1.7) + sin(q.y*14. - q.x*4. - uWind*2.3), sin(q.y*11. + q.x*3. - uWind*1.9) + sin(q.x*13. + q.y*7. + uWind*1.3));
  for (int k = 0; k < 4; k++) {
    vec4 d = uDrops[i*4 + k]; if (d.w <= 0.) continue;
    vec2 o = q - d.xy; float r = length(o) + 1e-4, s = r - d.z*.62;                                          // 一圈往外走，前头密、后头疏，越远越平
    slope += o/r*sin(s*mix(30., 21., smoothstep(-.3, .1, s)))*exp(-s*s*(s > 0. ? 60. : 9.))*d.w*.055*exp(-d.z*.75)*smoothstep(0., .07, d.z)/(.55 + r);
  }
  slope *= uWaves[i];
  vec3 n = normalize(cross(uX[i], uY[i])), bent = ray + (uX[i]/wide.x*slope.x + uY[i]/wide.y*slope.y)*2.*abs(dot(ray, n));
  vec2 go = vec2(dot(bent, uAcross)/dot(uAcross, uAcross), dot(bent, uAbove)/dot(uAbove, uAbove))/max(dot(bent, uAhead), .05)*.5 + .5 - vUv;
  return vec3(vUv + go/(1. + length(go)/.055), dot(slope, vec2(.35, .94)));                                     // 对面只画了门那一块、四周多出一点，偏得再远也别出去
}
vec3 beyond(int i, sampler2D far){ vec3 at = wavy(i); return texture2D(far, at.xy).rgb*(1. + clamp(at.z*3.2, -.45, .8)) + vec3(.5, .55, .6)*smoothstep(.05, .16, at.z)*.35; }
/** 能推的那条线：一根白线，正中一个圆把手，左右各一个小箭头。长短都按 1080 高算 */
vec3 handled(vec3 c, float x){
  vec2 p = vec2((vUv.x - x)*uPixel.y/uPixel.x, vUv.y - .5)*1080.; float one = 900.*uPixel.y, line = min(abs(p.x) - 1.5, length(p) - 20.);
  c = mix(c*(1. - .4*exp(-max(line, 0.)/8.)), vec3(1.), clamp(.5 - line/one, 0., 1.));
  vec2 a = vec2(abs(p.x) - 6.5, abs(p.y)); float along = clamp(dot(a - vec2(0., 6.), vec2(.64, -.77))/7.8, 0., 1.);   // 从 (6.5, 6) 斜着收到 (11.5, 0)
  return mix(c, vec3(.16), clamp(.5 - (length(a - mix(vec2(0., 6.), vec2(5., 0.), along)) - 1.1)/one, 0., 1.));
}
void main(){
  vec3 now = texture2D(uNow, vUv).rgb, c = now, far;
  if (uCount > 1) { far = beyond(1, uFar1); c = mix(c, far, show(1, c, far)); }
  far = beyond(0, uFar0); c = mix(c, far, show(0, c, far));
  if (uKind[0].z > 2.5) c = handled(c, uShow[0]);
  if (uPaged > .5) c = mix(c, now, texture2D(uPage, vUv).a);   // 贴在画面上的字一直在最前面
  gl_FragColor = vec4(c, 1.);
}`;

export function createDoors(three: typeof THREE, root: THREE.Object3D, render: Render) {
  const scene = new three.Scene(), flat = new three.OrthographicCamera(-1, 1, 1, -1, 0, 1), earlier = new three.PerspectiveCamera();
  const pair = <T>(make: () => T) => ({value: [make(), make()]});
  const u = {
    uNow: {value: null as THREE.Texture | null}, uRaw: {value: null as THREE.Texture | null}, uDepth: {value: null as THREE.Texture | null}, uPage: {value: null as THREE.Texture | null},
    uFar0: {value: null as THREE.Texture | null}, uFar1: {value: null as THREE.Texture | null}, uClip: {value: new three.Vector2()}, uPixel: {value: new three.Vector2()}, uDeep: {value: 0}, uPaged: {value: 0}, uCount: {value: 0},
    uAt: pair(() => new three.Vector3()), uX: pair(() => new three.Vector3()), uY: pair(() => new three.Vector3()), uShow: {value: [0, 0]}, uKind: pair(() => new three.Vector4()), uDrops: {value: Array.from({length: 8}, () => new three.Vector4())}, uWaves: {value: [0, 0]}, uWind: {value: 0},
    uAhead: {value: new three.Vector3()}, uAcross: {value: new three.Vector3()}, uAbove: {value: new three.Vector3()}, uBefore: {value: new three.Matrix4()},
  };
  const material = new three.ShaderMaterial({uniforms: u, vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader: GLSL, depthTest: false, depthWrite: false, toneMapped: false});
  const quad = new three.Mesh(new three.PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  scene.add(quad);
  const canvases = new Map<string, THREE.WebGLRenderTarget>();
  const canvas = (name: string, width: number, height: number, make: () => THREE.WebGLRenderTarget) => {
    let one = canvases.get(name);
    if (!one) canvases.set(name, one = make());
    if (one.width !== width || one.height !== height) one.setSize(width, height);
    return one;
  };
  const flatOne = () => new three.WebGLRenderTarget(2, 2, {depthBuffer: false});
  const layered = () => new three.WebGLRenderTarget(2, 2, {depthBuffer: false, generateMipmaps: true, minFilter: three.LinearMipmapLinearFilter});
  let boards: ReturnType<typeof createBoards> | undefined, slam: ReturnType<typeof createSlam> | undefined, print: ReturnType<typeof createPrint> | undefined, wash: ReturnType<typeof createWash> | undefined, camera: THREE.PerspectiveCamera | undefined;

  return {
    render(input: Input, path: Path, openings: Opening[], painter: Painter) {
      const {renderer, width, height, clock} = input, t = clock.worldFrame / clock.fps, road = path.road!;
      const compose = (now: THREE.Texture, color: THREE.Texture, depth: THREE.Texture | undefined, camera: THREE.PerspectiveCamera, list: Opening[], beyond: THREE.Texture[], target: THREE.WebGLRenderTarget, area?: Area, page?: THREE.Texture) => {
        const {eye} = path.cameraAt(t);
        u.uWind.value = t;
        list.forEach(({door, show, waves}, i) => {
          const {at, x, y} = road.cornersOf(door);
          u.uAt.value[i]!.set(...less(at, eye));
          u.uX.value[i]!.set(...x);
          u.uY.value[i]!.set(...y);
          u.uShow.value[i] = show;
          u.uKind.value[i]!.set(door.round ? 1 + Math.min(0.99, door.soft ?? 0) : 0, Number(Boolean(door.drawn)), door.mist ? {light: 2, split: 3}[String(door.mist)] ?? 1 : 0, door.high);
          u.uWaves.value[i] = waves?.much ?? 0;
          for (let k = 0; k < 4; k += 1) u.uDrops.value[i * 4 + k]!.set(...waves?.drops[k] ?? [0, 0, 0, 0] as const);
        });
        u.uCount.value = list.length;
        u.uFar0.value = beyond[0]!;
        u.uFar1.value = beyond[1] ?? null;
        u.uNow.value = now;
        u.uRaw.value = color;
        u.uDepth.value = depth ?? null;
        u.uDeep.value = Number(Boolean(depth));
        u.uPage.value = page ?? null;
        u.uPaged.value = Number(Boolean(page));
        u.uClip.value.set(camera.near, camera.far);
        u.uPixel.value.set(1.2 / width, 1.2 / height);
        const tall = Math.tan((camera.fov * Math.PI) / 360);
        u.uAcross.value.setFromMatrixColumn(camera.matrixWorld, 0).multiplyScalar(tall * camera.aspect);
        u.uAbove.value.setFromMatrixColumn(camera.matrixWorld, 1).multiplyScalar(tall);
        u.uAhead.value.setFromMatrixColumn(camera.matrixWorld, 2).negate();
        const was = path.cameraAt(Math.max(0, t - 0.4 / clock.fps), t);
        Object.assign(earlier, {fov: was.fov, aspect: camera.aspect, near: camera.near, far: camera.far});
        earlier.position.set(...less(was.eye, eye));   // 原点搬到镜头上，站得再远也算得准
        earlier.up.set(...was.up);
        earlier.lookAt(...less(was.look, eye));
        earlier.updateProjectionMatrix();
        earlier.updateMatrixWorld(true);
        u.uBefore.value.multiplyMatrices(earlier.projectionMatrix, earlier.matrixWorldInverse);
        const clear = renderer.autoClear;
        renderer.autoClear = false;
        cropTo(target, area);
        renderer.setRenderTarget(target);
        quad.material = material;
        renderer.render(scene, flat);
        target.scissorTest = false;
        renderer.autoClear = clear;
      };
      /** 站到门里那一边，照同一个镜头画一张 */
      const beyond = ({door, leg, area: asked, flip, slam: hit, print: pressed, wash: wave}: Opening, name: string): THREE.Texture => road.stand(leg, () => {
        const area = hit && t < hit.hit ? fallingAt(hit, t, path.cameraAt(t), width / height, clock.fps) : asked;
        const deeper = name.length < 3 ? road.openings(t, area).slice(0, 2) : [], farther = deeper.map((one, i) => beyond(one, name + i));
        const raw = canvas('raw', width, height, () => new three.WebGLRenderTarget(2, 2, {type: three.HalfFloatType, samples: 4, depthTexture: new three.DepthTexture(2, 2)}));
        const out = canvas(name, width, height, wave ? layered : flatOne), first = deeper.length ? canvas('first', width, height, flatOne) : out;
        raw.scissorTest = false;
        renderer.setRenderTarget(raw);
        renderer.clear();
        cropTo(raw, area);
        const shot = painter.paint(path, t, renderer, raw, !flip && !hit && !pressed && !wave && door.mist !== 'split'), color = raw.texture, depth = raw.depthTexture ?? undefined;
        // 正在掉下来的东西先画清楚，拖影在 slam.ts 里顺着它自己加
        const sharp = hit && t < hit.hit ? {clock: {...clock, fps: clock.fps * 100, worldFrame: t * clock.fps * 100}} : {};
        render({...input, ...sharp, color, depth, target: first, camera: shot.camera, area});
        if (hit) camera = shot.camera;
        if (deeper.length) compose(first.texture, color, depth, shot.camera, deeper, farther, out, area);
        shot.done();
        return out.texture;
      });

      // 翻牌、砸入、印上去、浪拍过来：两边各画一整张，连贴在画面上的字一起，再交给它们合成
      const asked = openings.find(({flip, slam: hit, print: pressed, wash: wave}) => flip ?? hit ?? pressed ?? wave), early = asked?.slam && t < asked.slam.hit && !road.stand(asked.leg, () => fallingAt(asked.slam!, t, path.cameraAt(t), width / height, clock.fps));
      const whole = early ? undefined : asked, list = openings.filter(one => one !== asked).slice(0, 2), far = list.map((one, i) => beyond(one, String(i)));
      const split = list.some(({door}) => door.mist === 'split');   // 能推的线：两边的字各归各，线推到哪就露到哪
      const flipping = whole?.flip && boardsAt(whole.flip, t, width / height, clock.fps);   // 翻牌只画两面各自露出来的那一块
      const inked = whole?.print, wave = whole?.wash, landed = Boolean(inked ? t >= inked.hit : wave && t >= wave.hit + SWAP), coming = inked ? !landed : wave && t < wave.hit - SWAP;   // 印上去的，碰上之前只画前一幕，之后只画后一幕；浪只有水盖满的那几帧两边都画
      const back = !whole || coming ? undefined : !flipping ? beyond(whole, wave ? 'w' : 'b') : flipping.back ? beyond({...whole, area: flipping.back}, 'b') : canvas('b', width, height, flatOne).texture;
      const target = whole ? canvas(flipping ? 'front' : 'face', width, height, flipping ? flatOne : layered) : input.target;
      painter.place(path, t, height);
      painter.follow(input.camera);
      const here = list.length ? canvas('here', width, height, flatOne) : target;
      const flying = whole?.slam && t >= whole.slam.hit;   // 前一幕正在碎开，墙脚那点暗看不出来，省下来
      if (!landed && (!flipping || flipping.front)) render({...input, target: here, bare: list.length > 0 && !split, ...(flipping ? {area: flipping.front} : {}), ...(flying ? {depth: undefined} : {})});
      if (list.length) {
        const pages: THREE.Object3D[] = [];
        if (!split) root.traverseVisible(object => { if (object.userData.page && object.children.some(one => one.layers.isEnabled(FRONT_LAYER))) pages.push(object); });   // 会发光的字已经调在画面里了，记下它盖住哪儿
        const page = pages.length ? canvas('page', width, height, flatOne) : undefined;
        if (page) {
          const clear = renderer.autoClear, {layers} = input.camera, mask = layers.mask;
          renderer.setRenderTarget(page);
          renderer.clear();
          renderer.autoClear = false;
          layers.set(FRONT_LAYER);
          for (const one of pages) renderer.render(one as THREE.Group, input.camera);
          layers.mask = mask;
          renderer.autoClear = clear;
        }
        compose(here.texture, input.color, input.depth, input.camera as THREE.PerspectiveCamera, list, far, target, undefined, page?.texture);
        if (!split) layPages(renderer, root, input.camera, target);
      }
      if (whole?.slam) (slam ??= createSlam(three)).render(renderer, target.texture, back!, canvases.get('raw')!.depthTexture, camera!, whole.slam, t, width, height, input.target, clock.fps);
      if (inked) (print ??= createPrint(three)).render(renderer, back ?? target.texture, inked, path.cameraAt(t), t, width, height, input.target);
      if (wave) (wash ??= createWash(three)).render(renderer, landed ? undefined : target.texture, back, wave, t, width, height, input.target);
      if (whole?.flip) (boards ??= createBoards(three)).render(renderer, target.texture, back!, whole.flip, flipping!, width, height, input.target);
    },
    dispose() {
      for (const one of canvases.values()) one.dispose();
      boards?.dispose();
      slam?.dispose();
      print?.dispose();
      wash?.dispose();
      material.dispose();
      quad.geometry.dispose();
    },
  };
}
