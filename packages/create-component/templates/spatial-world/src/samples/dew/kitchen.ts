/** 屋子：墙、窗框、台面柜子，和台面上有人住的痕迹。 */
import type {Stage} from '../../stage/types';
import {lathe, roundBox, type Kit} from './kit';

export const WINDOW = {x: [-14.4, -7.6], y: [11, 19.2], z: -7, bar: -11, rail: 15.9} as const;

export function createKitchen({three}: Stage, {solid, put}: Kit) {
  const {x: wx, y: wy} = WINDOW;
  put(solid({
    geometry: new three.BoxGeometry(64, 26, 0.5), color: [0.16, 0.2, 0.2], roughness: 0.6,
    surface: `if (vWorld.x > ${wx[0].toFixed(2)} && vWorld.x < ${wx[1].toFixed(2)} && vWorld.y > ${wy[0].toFixed(2)} && vWorld.y < ${wy[1].toFixed(2)}) discard;
      vec4 g = noiseOn(vWorld*.12, n);
      if (n.z > .5 && vWorld.y < 15.) {
        float row = floor(vWorld.y/.75); vec2 q = vec2(fract(vWorld.x/1.5 + mod(row, 2.)*.5)*1.5, fract(vWorld.y/.75)*.75);
        vec2 e = min(q, vec2(1.5, .75) - q); float gap = smoothstep(.02, .05, min(e.x, e.y));
        float one = fract(sin(dot(vec2(floor(vWorld.x/1.5 + mod(row, 2.)*.5), row), vec2(12.99, 78.23)))*43758.5);
        albedo *= mix(.35, .75 + .5*one, gap); rough = mix(.8, .13 + .1*one, gap);
        n = normalize(n + vec3((one - .5)*.03, (fract(one*7.) - .5)*.03, 0.));
      } else { albedo = vec3(.2, .19, .17)*(.7 + .5*g.r); rough = .9; }`,
  }), [{at: [0, 12.8, WINDOW.z]}]);
  put(solid({geometry: new three.BoxGeometry(1, 1, 1), count: 2, color: [0.17, 0.17, 0.16], roughness: 0.92}), [
    {at: [0, 25.6, 8], size: [64, 0.6, 32]}, {at: [20, 12, 6], size: [0.6, 28, 28]},
  ]);
  const wood = `vec4 g = noiseOn(vWorld*vec3(.05, .6, .6), n), f = noiseOn(vWorld*vec3(.4, 3., 3.), n);
    albedo *= .45 + .9*g.g; albedo *= .8 + .4*f.b; rough = .42 + .25*f.b; n = bumped(n, vWorld*vec3(.3, 1.2, 1.2), .012);`;
  const frame = roundBox(three, 1, 1, 1, 0.06, 3);
  const midX = (wx[0] + wx[1]) / 2;
  const midY = (wy[0] + wy[1]) / 2;
  const w = wx[1] - wx[0];
  const h = wy[1] - wy[0];
  put(solid({geometry: frame, count: 7, color: [0.42, 0.4, 0.35], roughness: 0.45, surface: 'n = bumped(n, vWorld*.8, .01);'}), [
    {at: [midX, wy[0] - 0.1, WINDOW.z + 0.25], size: [w + 1, 0.34, 1.3]},
    {at: [midX, wy[1] + 0.1, WINDOW.z], size: [w + 0.8, 0.4, 0.8]},
    {at: [wx[0] - 0.05, midY, WINDOW.z], size: [0.4, h, 0.8]},
    {at: [wx[1] + 0.05, midY, WINDOW.z], size: [0.4, h, 0.8]},
    {at: [WINDOW.bar, midY, WINDOW.z], size: [0.26, h, 0.4]},
    {at: [(wx[0] + WINDOW.bar) / 2, WINDOW.rail, WINDOW.z], size: [WINDOW.bar - wx[0], 0.2, 0.3]},
    {at: [(wx[1] + WINDOW.bar) / 2, WINDOW.rail, WINDOW.z], size: [wx[1] - WINDOW.bar, 0.2, 0.3]},
  ]);
  put(solid({geometry: roundBox(three, 15, 0.5, 6.9, 0.1), color: [0.2, 0.105, 0.05], surface: wood}), [{at: [-11.45, 8.75, -3.4]}]);
  put(solid({
    geometry: new three.BoxGeometry(14.6, 8.4, 6.2), color: [0.03, 0.075, 0.07], roughness: 0.5,
    surface: `float c = fract((vWorld.x + 18.9)/3.65)*3.65; float e = min(min(c, 3.65 - c), min(vWorld.y - .9, 8.1 - vWorld.y));
      if (n.z > .5) { albedo *= .35 + .65*smoothstep(.02, .06, abs(e - .12)); albedo *= 1. - .25*smoothstep(.62, .66, e)*(1. - smoothstep(.7, .78, e)); }`,
  }), [{at: [-11.45, 4.3, -3.6]}]);
  // 窗台上和台面上有人住的痕迹：锅、碗、橘子、瓶子
  put(solid({geometry: lathe(three, [[0, 0], [1.25, 0], [1.32, 0.08], [1.34, 1.5], [1.4, 1.56], [1.34, 1.6], [1.26, 1.52], [1.2, 0.1], [0, 0.08]]), color: [0.55, 0.56, 0.58], metal: 1, roughness: 0.3, thin: true,
    surface: 'rough = .26 + .2*noiseOn(vWorld*vec3(.2, 4., .2), n).b;'}), [{at: [-11.6, 9, -3.3]}]);
  put(solid({geometry: lathe(three, [[0, 0], [0.5, 0], [0.55, 0.1], [1.05, 0.55], [1.1, 0.62], [1.02, 0.6], [0.5, 0.16], [0, 0.14]]), color: [0.32, 0.4, 0.45], roughness: 0.2, thin: true}), [{at: [-8.9, 9, -3.9]}]);
  put(solid({
    geometry: new three.SphereGeometry(0.4, 40, 28), count: 4, color: [0.85, 0.3, 0.03], roughness: 0.42,
    surface: 'albedo *= .8 + .4*vPick.x; n = bumped(n, vWorld*2.4, .012);',
  }), [{at: [-9.2, 9.62, -3.8]}, {at: [-8.5, 9.6, -4.05]}, {at: [-8.85, 9.66, -3.4]}, {at: [-8.88, 10.2, -3.8]}]);
  put(solid({geometry: lathe(three, [[0, 0], [0.42, 0], [0.46, 0.06], [0.46, 1.9], [0.38, 2.2], [0.17, 2.5], [0.16, 3], [0.2, 3.05], [0.2, 3.15], [0, 3.15]]), count: 2, color: [0.03, 0.09, 0.06], roughness: 0.1}), [
    {at: [-14.2, 9, -4.9]}, {at: [-15.4, 9, -4.4], size: [0.9, 0.85, 0.9]},
  ]);
}
