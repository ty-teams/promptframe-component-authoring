/** 云海：贴着纸面的一层雾，山从里面冒出来。只在飞山水的时候画。 */
import type {Stage, V3, Volume} from '../../stage/types';
import type {TalePath} from './path';

export function createMist({three, noise}: Stage): Volume<TalePath> {
  const uniforms = {
    uNoise: {value: noise},
    uFar: {value: 1},
    uAt: {value: new three.Vector3()},
    uTop: {value: 1},
    uThick: {value: 0},
    uLitMist: {value: new three.Vector3()},
    uDimMist: {value: new three.Vector3()},
  };
  return {
    uniforms,
    glsl: /* glsl */ `
      uniform sampler2D uNoise; uniform float uFar; uniform vec3 uAt; uniform float uTop; uniform float uThick; uniform vec3 uLitMist; uniform vec3 uDimMist;
      float mist(vec3 p){
        vec2 q = p.xz + uTime*vec2(.35, .2);
        float big = textureLod(uNoise, q*.0105, 0.).r, mid = textureLod(uNoise, q*.043 + p.y*.02, 0.).g, fine = textureLod(uNoise, q*.17 - uTime*.01 + p.y*.06, 1.).b;
        float top = uTop*(.25 + 1.25*big*big + .35*mid);
        return clamp((top - p.y)/(uTop*.34) + (fine - .5)*.9, 0., 1.);
      }
      vec4 marchVolume(vec3 eye, vec3 ray, float stop, float jitter){
        vec3 o = eye*uFar + uAt; float far = min(stop*uFar, 210.);
        float roof = uTop*1.9, a = 0., b = far;
        if (abs(ray.y) > 1e-4) { float u = (roof - o.y)/ray.y, v = (-.5 - o.y)/ray.y; a = max(0., min(u, v)); b = min(far, max(u, v)); }
        else if (o.y > roof) b = 0.;
        float clear = 1.; vec3 sum = vec3(0.);
        if (b > a) {
          float before = a;
          for (int i = 0; i < 26; i++) {
            float k = (float(i) + jitter)/26.; float s = a + (b - a)*k*k;                 // 近处取得密
            vec3 p = o + ray*s; float d = mist(p)*uThick*(1. - exp(-s*.12));
            float keep = exp(-d*max(s - before, 0.)); before = s;
            float light = clamp(p.y/(uTop*1.2), 0., 1.);
            vec3 c = mix(uDimMist, uLitMist, light);
            c = mix(c, uLitMist, 1. - exp(-s*.012));
            sum += c*clear*(1. - keep); clear *= keep;
            if (clear < .01) break;
          }
        }
        return vec4(sum, clear);
      }`,
    update(path, t) {
      const mist = path.mistAt(t);
      if (!mist) return false;
      uniforms.uFar.value = mist.far;
      uniforms.uAt.value.set(...mist.at);
      uniforms.uTop.value = mist.top;
      uniforms.uThick.value = mist.thick;
      uniforms.uLitMist.value.set(...(mist.lit as V3));
      uniforms.uDimMist.value.set(...(mist.dim as V3));
      return true;
    },
  };
}
