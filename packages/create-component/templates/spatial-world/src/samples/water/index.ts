/** 装配这个世界：山河、水面、字、云和水滴。每帧把 path.ts 算好的结果交给它们。 */
import {cinema} from '../../stage/cinema';
import {createSky} from '../../stage/sky';
import type {World} from '../../stage/types';
import {createWater} from '../../stage/water';
import {createWords} from './words';
import {CLOUD_GLSL, createCloudNoise} from './cloud';
import {CONTOUR_GLSL, createContour} from './contour';
import {createLand} from './land';
import {createPath, DROP_RADIUS, type WaterPath} from './path';
import {RIVER_GLSL} from './river';
import {air, grade, PALETTE, PLACES, story} from './story';
import {bakeTerrain, LAND} from './terrain';
import {createTrees} from './trees';
import {createVapor} from './vapor';

const {halfX, zNear, zFar} = LAND;

export const world: World<WaterPath> = {
  story,
  air,
  createPath,

  build(stage) {
    const {three, air, noise, seed} = stage;
    const contour = createContour(three);
    const terrain = bakeTerrain(seed);
    const land = createLand(three, terrain, noise, air, contour);
    const trees = createTrees(three, terrain, air, contour, seed + 3);
    const sky = createSky(three, noise, air);
    const words = createWords(stage, {
      small: stage.words.small ?? '', large: stage.words.large ?? '', color: PALETTE.words, at: PLACES.words, width: 7,
    });
    const vapor = createVapor(three, seed + 9, words.samplePoint);
    const drop = {uDrop: {value: new three.Vector3()}, uDropSpeed: {value: 0}};
    const water = createWater(stage, {
      deep: PALETTE.waterDeep, shallow: PALETTE.waterShallow,
      uniforms: {...contour.uniforms, ...drop, uHeightMap: {value: land.heightMap}, uShadowMap: {value: land.shadowMap}},
      declare: WATER_DECLARE, shape: WATER_SHAPE, ripple: WATER_RIPPLE, paint: WATER_PAINT,
    });
    const parts = [land, trees, sky, words, vapor, water];

    return {
      objects: [sky.mesh, land.mesh, trees.mesh, water.mesh, words.mesh],
      front: [vapor.group],
      update(path, t, height) {
        contour.update(path, t);
        // 山还没开始长时整片沉在水下，不画能省一半时间
        land.mesh.visible = contour.uniforms.uFront.value > 3;
        trees.mesh.visible = contour.uniforms.uMaterial.value > 3;
        const shown = path.words(t);
        words.update(shown.show, shown.dissolve);
        vapor.update(path, t, height);
        drop.uDrop.value.set(...path.dropAt(t));
        const speed = (path.travelled(t + 0.05) - path.travelled(t - 0.05)) / 0.1;
        drop.uDropSpeed.value = t > path.impact && t < path.liftStart ? speed * 0.35 : 0;
      },
      resize: water.setSize,
      dispose() { for (const part of parts) part.dispose(); },
    };
  },

  look: cinema({grade, air, extras({three, seed}) {
    const shape = createCloudNoise(three, seed);
    const uniforms = {uShape: {value: shape}, uCenter: {value: new three.Vector3()}, uDrift: {value: 0}, uGrow: {value: 1}};
    return {
      volume: {
        glsl: CLOUD_GLSL, uniforms,
        update(path, t) {
          const cloud = path.cloudAt(t);
          uniforms.uCenter.value.set(...cloud.center);
          uniforms.uDrift.value = cloud.drift;
          uniforms.uGrow.value = cloud.grow;
          return cloud.visible;
        },
        dispose: () => shape.dispose(),
      },
      lens(path, t) {
        const size = path.dropSize(t) * DROP_RADIUS;
        const stretch = path.dropStretch(t);
        const side = size / Math.sqrt(stretch);
        return {position: path.dropAt(t), radii: [side, size * stretch, side], glint: t > path.impact && t < path.liftStart ? 1 : 0.35};
      },
    };
  }}),
};

// ---------------------------------------------------------------- 把湖、河、涟漪和等高线加到通用水面上
const WATER_DECLARE = /* glsl */ `
${CONTOUR_GLSL}
${RIVER_GLSL}
uniform sampler2D uHeightMap; uniform sampler2D uShadowMap; uniform vec3 uDrop; uniform float uDropSpeed;
/** 落水激起的圆波，和 contour.ts 用同一个相位，水面的起伏才会正好落在亮线上 */
vec2 splashSlope(vec2 xz, float age, float strength){
  if (age <= 0.) return vec2(0.);
  float d = length(xz) + 1e-4;
  float phase = 3.1*log(1. + d/.3) - 10.4*tanh(age*.6);
  return xz/d*sin(phase*6.2832)*smoothstep(.4, -.4, phase)*exp(-age*.55)*strength/(1. + d*.55);
}`;
const WATER_SHAPE = /* glsl */ `
  vec2 at = vec2((p.x + ${halfX.toFixed(1)})/${(halfX * 2).toFixed(1)}, (${zNear.toFixed(1)} - p.y)/${(zNear - zFar).toFixed(1)});
  bool onMap = at.x > 0. && at.x < 1. && at.y > 0. && at.y < 1.;
  float grown = risen(length(p));
  float bed = mix(-1.2, onMap ? texture2D(uHeightMap, at).r : -1.6, grown);   // 山还没长出来时，到处都是深水
  depth = clamp(-bed, 0., 1.6);
  open = smoothstep(34., 50., -p.y);                                          // 0 是河湖，1 是外海
  float river = ease_(3., 10., -p.y)*(1. - open)*grown;
  sparkle = mix(.5, 1., max(open, river));
  if (onMap) lit = smoothstep(-.04, .08, uSun.y/max(length(uSun.xz), .01) - texture2D(uShadowMap, at).r*grown + .02);
  // 河水顺流走。两份错开半个周期轮流用，否则贴图会被越拉越长；用「离河心多远」当坐标，水纹才跟着弯道走
  vec2 flow = riverFlow(p), side = vec2(-flow.y, flow.x);
  float cycle = fract(uTime*.55);
  vec2 local = vec2(p.x - riverX(-p.y), -p.y), stretch = vec2(.42, .27);
  vec2 stream = mix(wave((local - vec2(0., cycle*2.6))*stretch), wave((local - vec2(0., fract(cycle + .5)*2.6))*stretch + .37), abs(cycle*2. - 1.));
  near = mix(near, (side*stream.x + flow*stream.y)*.06, river);`;
const WATER_RIPPLE = /* glsl */ `
  slope += splashSlope(p, uAge, .5) + splashSlope(p, uAge - .94, .2);
  // 水滴在水面上走，身后拖一道人字形的波
  if (uDropSpeed > .02) {
    vec2 trail = p - uDrop.xz, forward = riverFlow(uDrop.xz);
    float along = -dot(trail, forward), behind = max(along, 0.);             // 前方必须截到 0，否则指数会溢出，冒出一圈怪影
    float beside = dot(trail, vec2(-forward.y, forward.x)), arm = abs(beside) - behind*.24;
    float wake = exp(-arm*arm*90./(1. + behind*2.))*smoothstep(-.05, .15, along)*exp(-behind*.75);
    slope += vec2(-forward.y, forward.x)*sign(beside)*wake*sin(arm*30.)*.1*min(uDropSpeed, 1.);
  }`;
const WATER_PAINT = /* glsl */ `
  // 岸边一线白沫
  float foamNoise = texture2D(uNoise, p*1.3 + flow*uTime*-.25).g*.6 + texture2D(uNoise, p*4.7 - flow*uTime*.5).b*.5;
  float foam = smoothstep(.07, .0, depth)*smoothstep(.5, .8, foamNoise)*grown*(river + .15)*step(bed, .02);
  color = mix(color, uZenith*2.2 + uHorizon*.9 + uSunColor*.2*lit, foam*.4);
  // 涟漪的亮线，随后变成等高线
  if (uLine > .001) {
    float line = contourLine(p, 0., 0.);
    float onWater = (1. - smoothstep(7., 24., uFront - length(p)))*smoothstep(.1, .8, length(p));
    color = mix(color, color*.55, uLine*.5);
    color += uLineColor*line*uLine*onWater*(.75 + .25*lit);
  }`;
