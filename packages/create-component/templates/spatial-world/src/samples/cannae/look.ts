/** 这部片自己的成像：微距镜头的虚化，加一层旧胶片的印相。没有泛光，没有光束，没有运动模糊。 */
import type * as THREE from 'three';
import {pathFor} from '../../stage/timeline';
import type {Look} from '../../stage/types';
import type {BattlePath} from './battle';
import {BLUR} from './story';

const VERTEX = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';

export const look: Look<BattlePath> = world => ({three}) => {
  const scene = new three.Scene();
  const flat = new three.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new three.Mesh(new three.PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  scene.add(quad);
  const lens = new three.ShaderMaterial({
    depthTest: false, depthWrite: false, toneMapped: false, vertexShader: VERTEX,
    uniforms: {uScene: {value: null}, uDepth: {value: null}, uClip: {value: new three.Vector2()}, uFocus: {value: 1}, uBlur: {value: 0}, uAspect: {value: 16 / 9}},
    fragmentShader: /* glsl */ `
      uniform sampler2D uScene; uniform sampler2D uDepth; uniform vec2 uClip; uniform float uFocus; uniform float uBlur; uniform float uAspect; varying vec2 vUv;
      float away(vec2 uv){ return uClip.x*uClip.y/mix(uClip.y, uClip.x, texture2D(uDepth, uv).x); }
      float spread(float z){ return min(uBlur*abs(1. - uFocus/z)*2.2, .02); }   // 虚成多大一个圆，占画面高度的几分之几
      void main(){
        vec3 sum = texture2D(uScene, vUv).rgb;
        float here = away(vUv), mine = spread(here), weight = 1.;
        if (uBlur > 0.) {
          float turn = fract(52.9829189*fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))))*6.2832;
          for (int i = 0; i < 48; i++) {
            float r = sqrt((float(i) + .5)/48.)*.02, a = turn + float(i)*2.39996;
            vec2 uv = vUv + vec2(cos(a)/uAspect, sin(a))*r;
            float z = away(uv), c = spread(z);
            if (z > here) c = min(c, mine);                                    // 清楚的东西，不让背后的虚影糊到它身上
            float w = smoothstep(r - .0015, r + .0015, c);
            sum += min(texture2D(uScene, uv).rgb, vec3(4.))*w; weight += w;
          }
        }
        gl_FragColor = vec4(sum/weight, 1.);
      }`,
  });
  const print = new three.ShaderMaterial({
    depthTest: false, depthWrite: false, toneMapped: false, vertexShader: VERTEX,
    uniforms: {uScene: {value: null}, uFrame: {value: 0}, uPixel: {value: new three.Vector2()}},
    fragmentShader: /* glsl */ `
      uniform sampler2D uScene; uniform float uFrame; uniform vec2 uPixel; varying vec2 vUv;
      uint mixBits(uvec3 v){ uint h = v.x*0x9e3779b1u ^ v.y*0x85ebca6bu ^ v.z*0xc2b2ae35u; h ^= h >> 15u; h *= 0x7feb352du; h ^= h >> 13u; h *= 0x846ca68bu; h ^= h >> 16u; return h; }
      float noise_(uvec2 p, uint salt){ return float(mixBits(uvec3(p, uint(uFrame)*5u + salt)) >> 8u)/16777216.; }
      void main(){
        // 片门里轻轻晃，不到一个像素
        vec2 sway = vec2(noise_(uvec2(1u), 1u), noise_(uvec2(2u), 2u)) - .5;
        vec3 c = texture2D(uScene, vUv + sway*uPixel*.9).rgb*(1. + (noise_(uvec2(3u), 3u) - .5)*.018);
        float grey = dot(c, vec3(.2126, .7152, .0722));
        c = mix(vec3(grey), c, .82);                                           // 褪色的彩色片
        c = 1. - exp(-max(c, 0.)*1.6);                                        // 亮部收住，纸不会死白
        c = pow(c, vec3(1./2.2));
        c = mix(c, c*c*(3. - 2.*c), .55);                                      // 加一点反差
        c = vec3(.022, .02, .018) + c*vec3(.955, .95, .93);                    // 黑不到底，像印在相纸上
        float coarse = noise_(uvec2(gl_FragCoord.xy/max(1., .0013/uPixel.y)), 4u) + noise_(uvec2(gl_FragCoord.xy), 5u) - 1.;
        c += coarse*.05*(1. - .55*c);
        gl_FragColor = vec4(clamp(c, 0., 1.), 1.);
      }`,
  });
  const sharp = new three.WebGLRenderTarget(4, 4, {type: three.HalfFloatType, depthBuffer: false});
  return {
    render({renderer, color, depth, target, camera, width, height, clock}) {
      const eye = camera as THREE.PerspectiveCamera;
      const pose = pathFor(world, clock.props.beats).cameraAt(clock.worldFrame / clock.fps);
      const draw = (material: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget) => {
        quad.material = material;
        renderer.setRenderTarget(to);
        renderer.render(scene, flat);
      };
      const autoClear = renderer.autoClear;
      renderer.autoClear = false;
      if (sharp.width !== width || sharp.height !== height) sharp.setSize(width, height);
      const u = lens.uniforms;
      u.uScene!.value = color;
      u.uDepth!.value = depth ?? null;
      u.uClip!.value.set(eye.near, eye.far);
      u.uFocus!.value = Math.hypot(...pose.eye.map((v, i) => v - pose.look[i]!)); // 对焦在看的那一点上
      u.uBlur!.value = depth ? BLUR[pose.shot ?? 0] ?? 0 : 0;
      u.uAspect!.value = width / height;
      draw(lens, sharp);
      print.uniforms.uScene!.value = sharp.texture;
      print.uniforms.uFrame!.value = clock.worldFrame;
      print.uniforms.uPixel!.value.set(1 / width, 1 / height);
      draw(print, target);
      renderer.autoClear = autoClear;
    },
    dispose() { sharp.dispose(); lens.dispose(); print.dispose(); quad.geometry.dispose(); },
  };
};
