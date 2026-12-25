/** 屋里的空气：窗外的光穿过潮气，照出一道道光柱；锅口还有一缕热气。 */
import type * as THREE from 'three';
import type {Stage, Volume} from '../../stage/types';
import type {DewPath} from './path';
import {WINDOW} from './kitchen';

export const createShafts = ({noise}: Stage): Volume<DewPath> => {
  const uniforms = {uNoise: {value: noise as THREE.Texture}, uDamp: {value: 1}, uHeat: {value: 0}};
  const {x, y, z, bar, rail} = WINDOW;
  const f = (value: number) => value.toFixed(2);
  return {
    uniforms,
    update(path, t) {
      const from = path.timeline.when('leaf', 0.16);
      uniforms.uDamp.value = 1 - Math.min(1, Math.max(0, (t - from) / 1.2));
      uniforms.uHeat.value = path.heatAt(t);
      return uniforms.uDamp.value > 0;
    },
    glsl: /* glsl */ `
      uniform sampler2D uNoise; uniform float uDamp; uniform float uHeat;
      float slab(float v, float a, float b, float s){ return smoothstep(a, a + s, v)*(1. - smoothstep(b - s, b, v)); }
      float throughWindow(vec3 p){
        float k = (${f(z)} - p.z)/min(uSun.z, -.05);
        vec2 q = p.xy + uSun.xy*k; float s = .12 + k*.012;
        float open = slab(q.x, ${f(x[0])}, ${f(x[1])}, s)*slab(q.y, ${f(y[0])}, ${f(y[1])}, s);
        open *= 1. - .85*slab(q.x, ${f(bar - 0.2)}, ${f(bar + 0.2)}, s*.5);
        open *= 1. - .8*slab(q.y, ${f(rail - 0.16)}, ${f(rail + 0.16)}, s*.5);
        return open*step(${f(z)}, p.z);
      }
      vec4 marchVolume(vec3 eye, vec3 ray, float stop, float jitter){
        float reach = min(stop, 34.); vec3 sum = vec3(0.); float keep = 1.;
        const int STEPS = 34; float dt = reach/float(STEPS);
        float toSun = max(dot(ray, uSun), 0.); float phase = .32 + .9*pow(toSun, 5.);
        for (int i = 0; i < STEPS; i++) {
          vec3 p = eye + ray*(float(i) + jitter)*dt;
          if (p.z < ${f(z)} || p.y < 0.) continue;
          float swirl = textureLod(uNoise, p.xy*.045 + vec2(uTime*.006, p.z*.05 - uTime*.004), 0.).r;
          float damp = .010*(.35 + 1.3*swirl)*uDamp;
          vec3 s = p - vec3(-11.6, 10.4, -3.3); s.x += sin(s.y*.7 - uTime*.6)*.16*max(s.y, 0.); s.z += .05*s.y;
          float wide = .7 + max(s.y, 0.)*.3;
          float steam = exp(-dot(s.xz, s.xz)/(wide*wide))*smoothstep(-.1, .5, s.y)*exp(-max(s.y, 0.)*.24);
          steam *= smoothstep(.32, .75, textureLod(uNoise, vec2(p.x*.09 + p.z*.05, p.y*.07 - uTime*.075), 0.).g)*.34*uDamp;
          float d = damp + steam; if (d < 1e-4) continue;
          vec3 light = uSunColor*vec3(.3, .42, .6)*throughWindow(p)*phase + uHorizon*.5;
          vec2 e = vec2(max(abs(p.x) - 3.5, 0.), max(p.z, 0.));          // 门边那圈暖意，把跟前的潮气也映亮
          light += vec3(1.7, .52, .1)*uHeat*.7*exp(-length(vec2(abs(abs(p.x) - 3.5), p.z - .1))*1.5)*step(.5, p.y)*step(p.y, 17.2);
          float take = exp(-d*dt); sum += keep*(1. - take)*light; keep *= take;
        }
        return vec4(sum, keep);
      }`,
  };
};
