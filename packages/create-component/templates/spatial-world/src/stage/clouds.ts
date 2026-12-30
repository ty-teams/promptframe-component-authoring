/**
 * 天上大朵的云，sky.ts 用；片子里只写 air 的 clouds，别的不用管。
 *
 * 真有厚薄的一层：底是平的，顶上一团团鼓起来。沿视线一步步走进去，每一步看太阳光穿过多厚的云才照得到这里，
 * 受光面、背光面、逆光透亮的薄边就自己分开了。先按一半的画面大小算好，再贴到天上；水里的倒影、海面映的天走同一条路。
 *
 * 多花多少：1080p 上几年前的游戏显卡每帧多 3 到 5 毫秒，集成显卡画 640×360 多 7 毫秒；没写 clouds 就什么都不算。头一回用到时，备花纹要四分之一秒。
 */
import type * as THREE from 'three';
import {createCloudNoise} from '../samples/water/cloud';
import {AIR_GLSL, sparing, type Air} from './air';
import {curve} from './maths';

/** clouds 写多少，地上往上看大约盖住几成；对应的门槛是照噪声的分布数出来的 */
const gateAt = curve([0, 0.16, 0.6, 1, 1.4, 1.8, 2.4], [0.66, 0.605, 0.565, 0.535, 0.5, 0.43, 0.14]);

const GLSL = /* glsl */ `
precision highp sampler3D;
#define STEPS 96
uniform sampler3D uPuff; uniform vec3 uCover; uniform float uTall; uniform float uDense; uniform vec2 uDrift; uniform float uPixel; uniform float uQuick; uniform vec3 uFlat;
varying vec3 vRay;
const float BASE = .9, ROUND = 6371.;   // 单位是公里：云底多高；地是圆的，越远的云沉得越低，天边才收得住
/** 朝 y 这么斜的方向走多远，才到 high 这么高 */
float reach(float y, float high){ return sqrt(y*y*ROUND*ROUND + 2.*ROUND*high + high*high) - y*ROUND; }
/** 这一片堆得多厚：0 以下没有云，1 顶到最高。t 是离镜头多远 */
float heapAt(vec3 p, float t){
  vec3 a = vec3(p.x*.105 + .13, .31, p.z*.105 + .13)*48. + .5, i = floor(a), f = a - i; a = (i + f*f*(3. - 2.*f) - .5)/48.;
  float heap = (textureLod(uPuff, a, 0.).r*.7 + textureLod(uPuff, vec3(p.x*.0091 - p.z*.0231, .77, p.x*.0231 + p.z*.0091), 0.).r*.3 - uCover.x)/.2;
  vec2 gap = p.xz - uDrift - uSun.xz/max(uSun.y, .1)*p.y;                                  // 地上晒着太阳，云就别挡在太阳前面：让出一块，边上正好透亮
  return heap - uCover.y*exp(-dot(gap, gap)*.9)*1.6 - uCover.z*smoothstep(9., 17., t);      // 太阳贴着天边时，天边留一道缝
}
/** 在云里多深，一团鼓包（三百米）算 1。0 以下在外面，数字大致是离云面多远。l 是花纹取得多糊，越远越糊，天边才不会碎成一片点；wide 是大块的花纹，写 -1 就现查，查到的留着给下一步用 */
float cloudAt(vec3 p, float heap, float l, float fine, inout float wide){
  float high = p.y - BASE, top = uTall*(heap > 0. ? pow(min(heap, 1.2), .65) : heap), f = min(min((top - high)/.3, high/.15 + .2), heap*3.6 + .5);
  if (f < -1.1) return f;
  float turn_ = .5*sin(p.x*.31 + 1.7*sin(p.z*.17)) + .4*sin(p.z*.27 - p.x*.11);         // 花纹隔一段会重复，换着切面用就看不出来
  vec3 q = vec3(p.x*uFlat.x, p.y - uTime*.002 + turn_, p.z*uFlat.y);
  if (wide < 0.) wide = textureLod(uPuff, vec3(q.x*.83 - q.z*.56, q.y, q.x*.56 + q.z*.83)/2.6, l - 1.3).r;
  float lump = mix(textureLod(uPuff, q/1.07, l).r, wide, uFlat.z);
  float d = f + (lump - .52)*3.4*mix(.25, 1., smoothstep(-.9, 0., f));                   // 离云身远的地方收住，天上才不会飘碎渣
  if (fine > 0. && d > 0.) {
    q.xz = p.xz;                                                                            // 细处不跟着摊开
    float bit = textureLod(uPuff, q/.62 + lump*.12, l + .8).g*.7 + (l > 1. ? .144 : textureLod(uPuff, q/.21, l + 2.3).g*.3);
    bit = mix(1. - bit, bit, clamp(high*6., .15, 1.));                                    // 顶上是一团团鼓包，底下是一丝丝的
    d -= (1. - bit)*1.1*fine*(1. - smoothstep(.2, 1.6, d));
  }
  return d;
}
float thickOf(float d){ return smoothstep(0., .9, d)*uDense; }
float henyey(float c, float g){ return (1. - g*g)/(12.566*pow(1. + g*g - 2.*g*c, 1.5)); }
void main(){
  vec3 ray = normalize(vRay); gl_FragColor = vec4(0., 0., 0., 1.);
  if (ray.y < .002) return;
  float from = reach(ray.y, BASE), to = min(reach(ray.y, BASE + uTall), 90.); if (from > 80.) return;
  float low = 1. - smoothstep(.08, .26, uSun.y);
  vec3 sun = normalize(vec3(uSun.x, mix(max(uSun.y, .05), -.07, low), uSun.z));   // 太阳贴着天边时，光从云的底下照上来
  float c = dot(ray, uSun), phase[4]; float keen = 1.;
  for (int k = 0; k < 4; k++) { phase[k] = mix(henyey(c, .82*keen), henyey(c, -.22*keen), .38); keen *= .55; }
  float t = from, pass = 1., deep = 0., before = 1., stride = 0.; vec3 light = vec3(0.);
  float warm = mix(1., .03 + .97*exp(-9.*ray.y)*pow(max(dot(normalize(ray.xz), normalize(uSun.xz + 1e-5)), 0.), 2.), low);   // 这时只有朝太阳那头的底边是亮的，别处沉下去
  vec3 above = skyDown(), below = uHorizon*mix(.5, 1.3, low) + above*.12;
  for (int n = 0; n < STEPS; n++) {
    if (t > to || pass < .02) break;
    vec3 p = ray*t; p.y += t*t*(1. - ray.y*ray.y)/(2.*ROUND); p.xz += uDrift;
    float l = log2(t*uPixel*45.), fine = 1. - smoothstep(12., 30., t), heap = heapAt(p, t), wide = -1., d = cloudAt(p, heap, l, fine, wide);
    if (d > 0. && before < 0.) { t -= stride*d/(d - before); before = 0.; continue; }       // 一步迈进了云里：退回到云面上再往里走，云边才干净
    float step_ = d > 0. || before == 0. ? uQuick*(.014 + t*.0016 + .05*clamp(d, 0., 1.)) : clamp(-d*.16, uQuick*(.02 + t*.0022), .7);
    if (d > 0.) {
      float thick = thickOf(d), tau = 0., was = 0., ahead = heapAt(p + sun*.6, t);
      for (int i = 0; i < 4; i++) {                                           // 朝太阳走几步，量一量挡在前面的云有多厚
        float next = .62*pow(float(i + 1)/4., 2.), mid = (was + next)*.5;
        tau += thickOf(cloudAt(p + sun*mid, mix(heap, ahead, mid/.6), l + float(i)*.5, i < 1 ? fine : 0., wide))*(next - was); was = next;
      }
      float lit = 0., a = 1., b = 1.; for (int k = 0; k < 4; k++) { lit += a*phase[k]*exp(-b*tau); a *= .55; b *= .42; }   // 光在云里来回弹，厚的地方也不会全黑
      float h = clamp((p.y - BASE)/uTall, 0., 1.), keep = exp(-thick*step_);
      vec3 color = uSunColor*lit*warm*5.*mix(.7, 1., clamp(d*1.5, 0., 1.)) + (above*(.10 + .34*h*h) + below*(1. - h)*.42)*(.6 + .4*exp(-d));
      light += pass*(1. - keep)*color; deep += pass*(1. - keep)*t; pass *= keep;
    }
    t += step_; before = before == 0. && d <= 0. && d > -.2 ? 0. : d; stride = step_;
  }
  if (pass > .996) return;
  pass = max(pass - .022, 0.)/.978;
  float gone = 1. - pass;                                                      // 越远越化进天边
  gl_FragColor = vec4(mix(skyColor(ray)*gone, light, exp(-deep/gone/42.)), pass);
}`;

export function createClouds(three: typeof THREE, air: Air) {
  const mipped = (map: THREE.Data3DTexture) => { map.generateMipmaps = true; map.minFilter = three.LinearMipmapLinearFilter; return map; };
  const target = new three.WebGLRenderTarget(4, 4, {type: three.HalfFloatType, depthBuffer: false});
  const uniforms = {...air.uniforms, uPuff: {value: null as THREE.Texture | null}, uCover: {value: new three.Vector3()}, uTall: {value: 1}, uDense: {value: 1}, uPixel: {value: 0}, uQuick: {value: 1}, uFlat: {value: new three.Vector3(1, 1, 0.38)}, uDrift: {value: new three.Vector2()}, uUnproject: {value: new three.Matrix4()}, uTurn: {value: new three.Matrix3()}};
  const material = new three.ShaderMaterial({
    uniforms, depthTest: false, depthWrite: false,
    vertexShader: 'varying vec3 vRay; uniform mat4 uUnproject; uniform mat3 uTurn; void main(){ vec4 p = uUnproject*vec4(position.xy, 0., 1.); vRay = uTurn*(p.xyz/p.w); gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: `${AIR_GLSL}${GLSL}`,
  });
  const camera = new three.Camera(), scene = new three.Scene(), quad = new three.Mesh(new three.PlaneGeometry(2, 2), material), size = new three.Vector2();
  quad.frustumCulled = false;
  scene.add(quad);
  const cover = {uClouds: {value: target.texture}, uCloudsAt: {value: new three.Vector3()}};
  return {
    uniforms: cover,
    /** 大朵的云盖在天空底色 c 上，接在 sky.ts 里 */
    glsl: /* glsl */ `
uniform sampler2D uClouds; uniform vec3 uCloudsAt; float cloudPass = 1.;   // cloudPass：云后面还透过来几成
vec3 puffsOver(vec3 c, vec3 d){ if (uCloudsAt.z < .5 || d.y < .001) return c; vec4 o = texture2D(uClouds, gl_FragCoord.xy*uCloudsAt.xy); cloudPass = o.a; return c*o.a + o.rgb; }
`,
    /** 画天之前调一次：照这个机位把云走一遍。没写 clouds 就什么都不做 */
    bake(renderer: THREE.WebGLRenderer, from: THREE.Camera) {
      const much = air.uniforms.uSkyClouds.value, to = renderer.getRenderTarget(), face = renderer.getActiveCubeFace(), level = renderer.getActiveMipmapLevel();
      cover.uCloudsAt.value.z = much > 0 ? 1 : 0;
      if (much <= 0) return;
      const {x: width, y: height} = to ? size.set(to.width, to.height) : renderer.getDrawingBufferSize(size), part = to && 'isWebGLCubeRenderTarget' in to ? 1 : 0.5, full = Math.min(1, Math.max(0, (much - 1.2) / 1));
      cover.uCloudsAt.value.set(1 / width, 1 / height, 1);
      const [w, h] = [Math.ceil(width * part), Math.ceil(height * part)];
      if (target.width !== w || target.height !== h) target.setSize(w, h);
      uniforms.uPuff.value ??= mipped(createCloudNoise(three, 1));
      const sun = air.uniforms.uSun.value.y, low = 1 - Math.min(1, Math.max(0, (sun - 0.08) / 0.18));
      uniforms.uCover.value.set(gateAt(much), (1 - full) * (1 - low), 4 * Math.max(0, low * 2 - 1) * Math.min(1, much / 2));
      uniforms.uPixel.value = 2 / Math.abs(from.projectionMatrix.elements[5]!) / h;   // 拍六面小图的相机，这个数是负的
      uniforms.uQuick.value = sparing(renderer, height) ? 2 : 1;   // 省着画（网页里的预览、水里映的天），步子放宽一倍
      uniforms.uFlat.value.set(1 - 0.58 * full, 1 - 0.4 * full, 0.38 + 0.16 * full);   // 满天的时候，一团团摊成一片片，大小也拉开
      uniforms.uTall.value = 1.5 - 0.9 * full;
      uniforms.uDense.value = 30 - 16 * full;
      uniforms.uDrift.value.set(0.026, 0.011).multiplyScalar(-air.uniforms.uTime.value);
      uniforms.uUnproject.value.copy(from.projectionMatrixInverse);
      uniforms.uTurn.value.setFromMatrix4(from.matrixWorld);
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      renderer.setRenderTarget(to, face, level);
    },
    dispose() { target.dispose(); material.dispose(); quad.geometry.dispose(); uniforms.uPuff.value?.dispose(); },
  };
}
