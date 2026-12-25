/** 屋里漂着的潮气，一粒一粒：走进月光的光柱才亮，靠近门边的被热气托着往上走。 */
import {AIR_GLSL} from '../../stage/air';
import {seededRandom} from '../../stage/maths';
import type {Stage} from '../../stage/types';
import {WINDOW} from './kitchen';

export function createDust({three, air, seed}: Stage) {
  const COUNT = 5200;
  const random = seededRandom(seed + 5);
  const at = new Float32Array(COUNT * 3);
  const pick = new Float32Array(COUNT * 4);
  for (let i = 0; i < COUNT; i += 1) {
    const warm = i % 9 === 0; // 每九粒里有一粒守在门缝边上
    at.set(warm
      ? [-3.62 - random() ** 2 * 0.7, 8 + random() * 8, 0.12 + (random() - 0.3) * 0.7]
      : [-16 + random() * 14, 6 + random() * 13, -6.6 + random() * 13], i * 3);
    pick.set([random(), random(), random(), warm ? 1 : 0], i * 4);
  }
  const geometry = new three.BufferGeometry();
  geometry.setAttribute('position', new three.BufferAttribute(at, 3));
  geometry.setAttribute('aPick', new three.BufferAttribute(pick, 4));
  const uniforms = {...air.uniforms, uHeight: {value: 1080}, uHeat: {value: 0}, uShow: {value: 1}, uFocus: {value: new three.Vector2(1, 0)}};
  const {x, y, z, bar} = WINDOW;
  const material = new three.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: three.AdditiveBlending,
    vertexShader: /* glsl */ `
      ${AIR_GLSL}
      attribute vec4 aPick; uniform float uHeight; uniform float uHeat; uniform float uShow; uniform vec2 uFocus; varying vec3 vColor; varying float vSoft;
      // 冰箱挡在前面时看不见
      float hidden(vec3 p){
        vec3 d = p - cameraPosition, inv = 1./(d + 1e-6), a = (vec3(-3.5, .5, -6.4) - cameraPosition)*inv, b = (vec3(3.5, 17., 1.1) - cameraPosition)*inv;
        vec3 lo = min(a, b), hi = max(a, b); float near = max(lo.x, max(lo.y, lo.z)), far = min(hi.x, min(hi.y, hi.z));
        return step(near, far)*step(0., far)*step(near, .999);
      }
      void main(){
        vec3 p = position;
        float slow = .5 + aPick.x;
        p += vec3(sin(uTime*.31*slow + aPick.y*40.), sin(uTime*.23*slow + aPick.z*37.), cos(uTime*.27*slow + aPick.x*31.))*mix(.5, .1, aPick.w);
        if (aPick.w > .5) { float u = fract(aPick.y + uTime*.05*slow); p.y = 8. + u*8.6; p.x -= .5*u*aPick.z; }
        float k = (${z.toFixed(2)} - p.z)/min(uSun.z, -.05); vec2 q = p.xy + uSun.xy*k;
        float lit = step(${x[0].toFixed(2)}, q.x)*step(q.x, ${x[1].toFixed(2)})*step(${y[0].toFixed(2)}, q.y)*step(q.y, ${y[1].toFixed(2)})*step(.2, abs(q.x - ${bar.toFixed(2)}));
        vec4 mv = viewMatrix*vec4(p, 1.); gl_Position = projectionMatrix*mv;
        float far = max(-mv.z, .05), size = .006 + .012*aPick.z*aPick.z;
        float pixels = uHeight*size*projectionMatrix[1][1]/far;
        float open = min(abs(far - uFocus.x)/far*uFocus.y*.03, .03)*uHeight*1.7;      // 虚化成一个圆斑
        float whole = max(pixels + open, 1.7); gl_PointSize = whole; vSoft = clamp(open/whole, 0., 1.);
        float fade = min(1., pixels/1.7)*smoothstep(.15, .6, far)*(1. - hidden(p))*max(pow(max(pixels, 1.7)/whole, 1.15), .012);
        vColor = (uSunColor*lit*.26 + uHorizon*.25)*(1. - aPick.w) + vec3(1.7, .6, .16)*uHeat*1.3*aPick.w;
        vColor *= fade*uShow*(.6 + .4*sin(uTime*(1. + 2.*aPick.x) + aPick.y*50.));
      }`,
    fragmentShader: `varying vec3 vColor; varying float vSoft; void main(){ float r = length(gl_PointCoord - .5)*2.; if (r > 1.) discard; gl_FragColor = vec4(vColor*mix(exp(-r*r*3.), smoothstep(1., .82, r)*(.75 + .25*r), vSoft), 1.); }`,
  });
  const points = new three.Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = 3;
  return {
    points,
    update(focus: {distance: number; blur: number}, height: number, heat: number, show: number) {
      uniforms.uFocus.value.set(focus.distance, focus.blur);
      uniforms.uHeight.value = height;
      uniforms.uHeat.value = heat;
      uniforms.uShow.value = show;
      points.visible = show > 0;
    },
    dispose() { geometry.dispose(); material.dispose(); },
  };
}
