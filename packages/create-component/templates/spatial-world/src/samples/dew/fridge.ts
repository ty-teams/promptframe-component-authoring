/** 冰箱：门框、藏在里面的那圈热管子、会化开的两扇门。冷藏室里的东西不搭几何，按视线算出来。 */
import type * as THREE from 'three';
import type {V3} from '../../stage/maths';
import type {Stage} from '../../stage/types';
import {roundBox, type Kit} from './kit';

/** 门圈上走到哪里：给一个面上的点，返回沿着管子走了多远，单位和世界一样 */
const LOOP = /* glsl */ `
float along(vec2 p, vec4 box){       // box：左 右 下 上
  float w = box.y - box.x, h = box.w - box.z;
  float dl = abs(p.x - box.x), dr = abs(p.x - box.y), db = abs(p.y - box.z), dt = abs(p.y - box.w);
  float m = min(min(dl, dr), min(db, dt));
  if (m == dl) return p.y - box.z;
  if (m == dt) return h + p.x - box.x;
  if (m == dr) return h + w + box.w - p.y;
  return h*2. + w + box.y - p.x;
}
const vec4 UPPER = vec4(-3.26, 3.26, 6.46, 16.8);
const vec4 LOWER = vec4(-3.26, 3.26, .84, 6.02);
`;

export function createFridge({three}: Stage, {solid, put}: Kit) {
  const ENAMEL: V3 = [0.62, 0.6, 0.53];
  const enamel = `vec4 g = noiseOn(vWorld*.9, n); rough = .26 + .1*g.b; n = bumped(n, vWorld*.35, .0035);`;

  // 正面：四周是门框，中间往里是冷藏室。里面不用真的搭，按视线算出碰到哪面墙
  put(solid({
    geometry: roundBox(three, 7, 16.6, 6.4, 0.3), color: ENAMEL, declare: LOOP + /* glsl */ `
      float band(vec2 p, vec4 b){ vec2 c = vec2((b.x + b.y)*.5, (b.z + b.w)*.5), h = vec2(b.y - b.x, b.w - b.z)*.5; vec2 q = abs(p - c) - h; return length(max(q, 0.)) + min(max(q.x, q.y), 0.); }
      vec3 cold(vec3 p, vec3 v, vec4 b){                     // 从门口往里看
        vec3 lo = vec3(b.x + .3, b.z + .3, -5.6), hi = vec3(b.y - .3, b.w - .3, 0.);
        vec3 inv = 1./v; vec3 far = max((lo - p)*inv, (hi - p)*inv); far.z = (lo.z - p.z)*inv.z;
        float t = min(far.x, min(far.y, far.z));
        vec3 q = p + v*t;
        float up = (q.y - lo.y)/(hi.y - lo.y);
        vec3 c = mix(vec3(.012, .035, .06), vec3(.16, .34, .46), up*up)*(t == far.z ? 1. : .72);
        if (t == far.y && v.y < 0.) c = vec3(.03, .085, .115)*(1. - .1*abs(q.z + 1.));                 // 底板
        c *= .5 + .5*smoothstep(0., 1.2, min(min(q.x - lo.x, hi.x - q.x), 9.));
        c *= .92 + .08*step(.06, fract(q.y*1.4))*step(.0, q.z + 5.5);
        float tall_ = hi.y - lo.y, count = tall_ > 7. ? 4. : 2., first = 1e6;
        for (int i = 1; i < 4; i++) {                          // 毛玻璃隔板，先碰到的那块挡住后面的
          if (float(i) >= count) break;
          float y = lo.y + tall_*float(i)/count, s = (y - p.y)*inv.y;
          if (s > 0. && s < t && s < first) { first = s; vec3 e = p + v*s; float u = float(i)/count; c = mix(c, vec3(.05, .13, .17)*(.5 + 1.5*u), .8)*(1. - .1*abs(e.z + 2.)*.5); c = mix(c, vec3(.2, .46, .52), smoothstep(-.46 - uSoft, -.4 + uSoft*.5, e.z)*(1. - uSoft*1.5)); }
        }
        for (int k = 0; k < 2; k++) {                          // 隔板上的瓶瓶罐罐，两排
          float z = k == 0 ? -4.2 : -2.2, s = (z - p.z)*inv.z; if (s < 0. || s > t || s > first) continue;
          vec3 e = p + v*s; float rows = (e.y - lo.y)/tall_*count, row = floor(rows), high = tall_/count;
          float cw = mix(.82, 1.02, float(k)), cell = floor(e.x/cw), id = fract(sin(dot(vec3(cell, row, float(k) + b.z), vec3(127.1, 311.7, 74.7)))*43758.5);
          if (id < .3 || e.x < lo.x + .3 || e.x > hi.x - .3) continue;
          float top_ = min(high*.84, mix(.5, 1.75, fract(id*17.))), half_ = mix(.2, .4, fract(id*31.));
          vec2 q2 = vec2(fract(e.x/cw)*cw - cw*.5, (e.y - lo.y) - row*high);
          float neck = fract(id*7.) > .5 ? smoothstep(top_*.62, top_*.78, q2.y)*.55 : 0.;
          float body = half_*(1. - neck), wide = abs(q2.x)/body, soft = uSoft + s*.0012;
          float seen = smoothstep(-soft, soft, body - abs(q2.x))*smoothstep(-soft, soft, top_ - .1*(1. - sqrt(max(1. - pow(min(wide, 1.), 4.), 0.))) - q2.y);
          if (seen < .004) continue; wide = min(wide, .985);
          float round_ = sqrt(1. - wide*wide*.92), mood = fract(id*53.);
          vec3 tint = mood < .3 ? vec3(.55, .2, .08) : mood < .55 ? vec3(.16, .34, .2) : mood < .8 ? vec3(.62, .56, .42) : vec3(.5, .36, .1);
          float label = smoothstep(-soft, soft, q2.y - top_*.2)*smoothstep(-soft, soft, top_*.5 - q2.y);
          vec3 one = mix(tint*.8, vec3(.72, .72, .64), label*.55);
          float lit = .3 + .7*fract(rows), rim = pow(max(1. - abs(wide*sign(q2.x) + .55)*3.2, 0.), 2.);
          vec3 full = one*(.06 + .4*lit)*round_*(k == 0 ? .5 : .9) + vec3(.2, .4, .45)*rim*.3 + tint*vec3(.5, .9, 1.)*pow(wide, 6.)*.35*lit;   // 玻璃边上透一点冷光
          full *= .55 + .45*smoothstep(0., .22, q2.y);                                                                                     // 贴着隔板的地方暗下去
          c = mix(c, full, seen);
        }
        return c + vec3(.35, .75, .95)*exp(-length((q - vec3(0., hi.y, -2.4))*vec3(.5, 1.2, .5))*1.1)*.55;
      }`,
    surface: `${enamel}
      if (normalize(vNormalW).z > .5 && vWorld.z > -.2) {
        vec2 p = vWorld.xy; float up = band(p, UPPER), low = band(p, LOWER);
        bool top = p.y > 6.24; float d = top ? up : low;
        vec3 v = normalize(vWorld - cameraPosition);
        if (d < -.3) { albedo = vec3(0.); rough = 1.; metal = 0.; glow += cold(vWorld, v, top ? UPPER : LOWER)*(.25 + .75*uOpen); }
        else {
          float skin = smoothstep(.2, .235, abs(d));             // 门框外皮剖开一条，露出管子
          if (uOpen > .02 && abs(d) < .21*smoothstep(.0, .5, uOpen)) discard;
          glow += AMBER*uHeat*(.9*exp(-d*d*16.) + .12)*skin;
        }
      } else {
        float edge = max(-vWorld.z, 0.);
        glow += AMBER*uHeat*(.8*exp(-edge*5.) + .13*exp(-edge*1.2))*step(3.3, abs(vWorld.x));
      }`,
  }), [{at: [0, 8.8, -3.2]}]);
  // 门框里填的保温层，被管子烤得发暖
  put(solid({
    geometry: new three.PlaneGeometry(6.9, 16.5), color: [0.2, 0.16, 0.1], roughness: 0.95, declare: LOOP + /* glsl */ `
      float line(vec2 p, vec4 b){ vec2 c = vec2((b.x + b.y)*.5, (b.z + b.w)*.5), h = vec2(b.y - b.x, b.w - b.z)*.5; vec2 q = abs(p - c) - h; return abs(length(max(q, 0.)) + min(max(q.x, q.y), 0.)); }`,
    surface: `vec4 g = noiseOn(vWorld*1.3, n); albedo *= .5 + g.b; n = bumped(n, vWorld*1.3, .03);
      float d = min(line(vWorld.xy, UPPER), line(vWorld.xy, LOWER)); glow += AMBER*uHeat*.5*exp(-d*7.);`,
  }), [{at: [0, 8.8, -0.42]}], false);
  // 管子：制冷剂带着热一股一股往前走
  const loop = (left: number, right: number, low: number, high: number) => {
    const r = 0.34;
    const path = new three.CurvePath<THREE.Vector3>();
    const v = (x: number, y: number) => new three.Vector3(x, y, -0.2);
    path.add(new three.LineCurve3(v(left, low + r), v(left, high - r)));
    path.add(new three.QuadraticBezierCurve3(v(left, high - r), v(left, high), v(left + r, high)));
    path.add(new three.LineCurve3(v(left + r, high), v(right - r, high)));
    path.add(new three.QuadraticBezierCurve3(v(right - r, high), v(right, high), v(right, high - r)));
    path.add(new three.LineCurve3(v(right, high - r), v(right, low + r)));
    path.add(new three.QuadraticBezierCurve3(v(right, low + r), v(right, low), v(right - r, low)));
    path.add(new three.LineCurve3(v(right - r, low), v(left + r, low)));
    path.add(new three.QuadraticBezierCurve3(v(left + r, low), v(left, low), v(left, low + r)));
    return new three.TubeGeometry(path, 420, 0.085, 14, true);
  };
  const pipeInput = (box: string) => ({
    color: [0.5, 0.2, 0.09] as V3, roughness: 0.3, metal: 0.75, declare: LOOP,
    surface: `float s = along(vWorld.xy, ${box}); float wave = pow(.5 + .5*sin(s*1.25 - uTime*4.2), 3.);
      rough = .24 + .2*noiseOn(vWorld*2.2, n).b;
      float face = max(dot(n, normalize(cameraPosition - vWorld)), 0.);
      glow += mix(vec3(1.25, .2, .03), vec3(3.6, 1.5, .42), wave*face)*uHeat*(.35 + 1.25*wave)*(.35 + .65*face);`,
  });
  put(solid({geometry: loop(-3.26, 3.26, 6.46, 16.8), ...pipeInput('UPPER')}), [{at: [0, 0, 0]}], false);
  put(solid({geometry: loop(-3.26, 3.26, 0.84, 6.02), ...pipeInput('LOWER')}), [{at: [0, 0, 0]}], false);
  // 门化开：从门缝那一侧开始，一粒一粒散掉
  const melt = `float gone = uOpen*1.62 - (vWorld.x + 3.6)/7.2*.5 - noiseOn(vWorld*.071, n).r*.42 - noiseOn(vWorld*.23, n).g*.12 - noiseOn(vWorld*.6, n).b*.02;
    if (gone > 0.) discard;
    glow += AMBER*1.3*exp(gone*17.)*step(.001, uOpen);`;
  const door = (w: number, h: number) => roundBox(three, w, h, 0.86, 0.3, 8);
  const doorSkin = `${melt} ${enamel}
    glow += AMBER*uHeat*(1. - uOpen)*.55*exp(-max(vWorld.z - .25, 0.)*6.)*(1. - smoothstep(.0, .6, n.z));
    if (uRim > .001 && vWorld.z > .4) {   // 开场像热成像一样，门边透出一圈暖
      vec2 off = abs(vWorld.xy - vec2(0., vWorld.y > 6.24 ? 11.63 : 3.43)) - vec2(3.26, vWorld.y > 6.24 ? 5.17 : 2.59);
      float ring = abs(length(max(off, 0.)) + min(max(off.x, off.y), 0.));
      glow += AMBER*uRim*(1.1*exp(-ring*5.5) + .22*exp(-ring*1.1));
    }`;
  put(solid({geometry: door(7, 10.44), color: ENAMEL, surface: doorSkin}), [{at: [0, 11.74, 0.68]}]);
  put(solid({geometry: door(7, 5.44), color: ENAMEL, surface: doorSkin}), [{at: [0, 3.36, 0.68]}]);
  put(solid({
    geometry: roundBox(three, 1, 1, 1, 0.04), count: 2, color: [0.03, 0.032, 0.036], roughness: 0.7,
    surface: `${melt} float fold = sin(vWorld.z*60.); n = normalize(n + vec3(0., 0., .25*fold)); glow += AMBER*uHeat*.13*(.55 + .45*fold);`,
  }), [{at: [0, 11.74, 0.13], size: [6.72, 10.2, 0.27]}, {at: [0, 3.36, 0.13], size: [6.72, 5.2, 0.27]}], false);
  const chrome = {color: [0.75, 0.76, 0.78] as V3, metal: 1, roughness: 0.16};
  const bar = new three.CapsuleGeometry(0.13, 1, 10, 24);
  put(solid({geometry: bar, count: 2, ...chrome, surface: melt}), [
    {at: [-2.75, 9.6, 1.62], size: [1, 2.5, 1]}, {at: [-2.75, 4.5, 1.62], size: [1, 1.5, 1]},
  ]);
  put(solid({geometry: new three.CylinderGeometry(0.11, 0.15, 0.55, 20), count: 4, ...chrome, surface: melt}),
    [10.7, 8.5, 5.2, 3.8].map(y => ({at: [-2.75, y, 1.34] as V3, turn: [Math.PI / 2, 0, 0] as V3})), false);
}
