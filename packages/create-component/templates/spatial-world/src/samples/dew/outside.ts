/** 窗外：接住水汽的那片叶子，几根枝，再往后一层比一层淡的树梢和山。 */
import type {Stage} from '../../stage/types';
import type {Kit, Place} from './kit';
import {LEAF} from './path';

export function createOutside({three}: Stage, {solid, put}: Kit) {
  const leaf = () => {
    const geometry = new three.PlaneGeometry(1, 1, 40, 80);
    const p = geometry.attributes.position!;
    for (let i = 0; i < p.count; i += 1) {
      const u = p.getX(i) * 2; //          -1..1 横着
      const v = p.getY(i) + 0.5; //        0..1 从叶柄到叶尖
      const half = 0.27 * Math.sin(Math.PI * v ** 0.78) ** 0.85 * (1 - 0.22 * v);
      const x = u * half;
      const rib = Math.exp(-Math.abs(u) * 16) * 0.012;
      const wave = 0.012 * Math.sin(v * 26 + Math.abs(u) * 5) * Math.abs(u);
      p.setXYZ(i, x, 0.42 * Math.abs(u) ** 1.7 * half - rib - 0.32 * (v - 0.35) ** 2 + wave, -(v - 0.42));
    }
    geometry.computeVertexNormals();
    return geometry;
  };
  const leaves: Place[] = [
    {at: [LEAF[0], LEAF[1] - 0.02, LEAF[2]], size: [3.3, 3.3, 3.3], turn: [0.1, 0.62, 0.03]},
    {at: [-11.3, 12.5, -13.4], size: [3, 3, 3], turn: [0.25, 1.9, 0.3]},
    {at: [-7.9, 12.3, -13.9], size: [3.4, 3.4, 3.4], turn: [0.2, -0.7, -0.35]},
    {at: [-10.6, 14.7, -15.2], size: [3.2, 3.2, 3.2], turn: [-0.1, 1.2, 0.5]},
    {at: [-8.2, 15.4, -15.8], size: [3, 3, 3], turn: [-0.2, -1, -0.4]},
    {at: [-12.8, 11.4, -15], size: [3.6, 3.6, 3.6], turn: [0.3, 2.6, 0.1]},
    {at: [-9.4, 11, -14.6], size: [3.4, 3.4, 3.4], turn: [0.35, 0.1, 0.2]},
    {at: [-6.6, 11.6, -15.6], size: [3.4, 3.4, 3.4], turn: [0.2, -1.6, -0.3]},
  ];
  put(solid({
    geometry: leaf(), count: leaves.length, color: [0.035, 0.12, 0.03], roughness: 0.38, thin: true,
    surface: `float v = .42 - vLocal.z, side = abs(vLocal.x); float half_ = max(.27*pow(sin(3.1416*pow(clamp(v, .001, .999), .78)), .85)*(1. - .22*v), 1e-3), u = side/half_;
      float vein = abs(fract((v - side*.9)*13.) - .5)*2.; vein = smoothstep(.86, .97, vein)*(1. - u*.6);
      float mid = 1. - smoothstep(.0, .035, u); float ribs = max(vein*.6, mid);
      vec4 g = noiseOn(vWorld*.5, n); albedo *= .6 + .8*g.g; albedo = mix(albedo, vec3(.13, .23, .07), ribs*.6); rough = .74 + .2*g.b;
      float back = max(dot(-n, uSun), 0.) + .25*max(dot(normalize(vWorld - cameraPosition), uSun), 0.);
      glow += uSunColor*back*vec3(.1, .2, .016)*(1.1 - .6*ribs)*(.7 + .5*g.g);`,
  }), leaves, false);
  put(solid({geometry: new three.CylinderGeometry(0.06, 0.09, 1, 14), count: 3, color: [0.05, 0.045, 0.025], roughness: 0.8}), [
    {at: [-10.3, 12.2, -14], size: [1, 7, 1], turn: [0.2, 0, -0.5]},
    {at: [-8.6, 13, -15.2], size: [1, 6.4, 1], turn: [0.1, 0, 0.3]},
    {at: [-10.4, 12.75, -13], size: [0.5, 1.7, 0.5], turn: [1.2, 0.5, 0.2]},
  ], false);
  // 远处的树梢和山，一层比一层淡
  const ridge = put(solid({
    geometry: new three.PlaneGeometry(1, 1), count: 4, color: [0.012, 0.022, 0.022], roughness: 1, thin: true, pick: i => [i, 0, 0, 0],
    surface: `float k = vPick.x; float line = textureLod(uNoise, vec2(vWorld.x*mix(.011, .0016, k/3.) + k*.37, .31 + k*.17), 0.).r*mix(13., 46., k/3.)
      + textureLod(uNoise, vec2(vWorld.x*.035 + k*.2, .7), 0.).b*(3.2 - k*.9) - mix(7., 2., k/3.);
      if (vWorld.y > line) discard;`,
  }), [
    {at: [-20, 0, -45], size: [220, 60, 1]}, {at: [-30, 0, -90], size: [420, 90, 1]},
    {at: [-50, 0, -190], size: [900, 160, 1]}, {at: [-90, 0, -380], size: [1700, 260, 1]},
  ], false);
  return {ridge};
}
