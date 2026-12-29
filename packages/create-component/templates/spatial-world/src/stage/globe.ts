/**
 * 一颗地球：看得清海岸线，有大气的蓝边、云、昼夜，夜里那一面亮着城市；线照着时间一段段接过去，点从几个地方起、越长越快。
 * 航线、海底电报线、一场疫病、一支船队、货怎么运到你手里，凡是“从这儿到那儿，后来到处都是”，都用它讲。
 *
 *   export const world = {pictures: GLOBE_PICTURES, …}                              // 两张图随工程带着：public/earth.jpg、earthmap.png
 *   // createPath 里：镜头写成“对着哪儿、离多远、歪着看多少度”，cameraAt 直接用
 *   cameraAt: t => ({...overGlobe({lat: lat(t), lon: lon(t), away: away(t), tilt: tilt(t)}), fov: 36, near: .5, far: 4000})
 *   lightAt: t => ({...SPACE_LIGHT, sun: sunOver(10, -60)})                          // 太阳直射哪儿。背过去的那一面就是夜里
 *   // build 里
 *   const globe = createGlobe(stage, {lines: [{path: [[51.1, 1.3], [50.9, 1.7]], from: 1, to: 2}], dots: [{at: [51.5, -.1], when: 1}]});
 *   // update 里：t 是片子的第几秒；city 是城市亮起来几成，0 到 1；clouds 是云多厚；glow 让所有的线一齐亮一下，写 1 就很亮，留给全接通的那一刻
 *   globe.update(t, {city: 1, clouds: .7});                                          // globe.objects 放进 objects，天空照常用 createSky
 *
 * 半径是 100，球心在原点。北纬、东经为正。onGlobe(纬度, 经度, 离地多高) 换成世界里的位置，要在上面放别的东西就用它。
 *
 * 线：path 写要经过的几个点，两点之间自己沿着球面走最短的路；from、to 是第几秒从头接到尾。线头最亮，接过去以后暗下来，上面一直有一小截一小截的光在跑。
 *   海底的线要绕开陆地，多给几个拐弯的点；飞机、船的航线写 high（中间拱多高，8 就很显眼）。
 * 点：when 是第几秒亮起来，刚亮最亮，再暗下去。几百几千个点不用一个个写时刻：
 *   spreading(spots, seeds, {from: 6, to: 10})   离 seeds 近的先亮，每隔同样长的时间翻一倍，所以看着越来越快；spots 用 globeSpots(stage, 900) 取，人多的地方取得多
 *
 * 怎么拍：
 *   先贴近一个观众认得的海岸线，再拉开，人才知道自己在哪；一上来就是整颗球，谁也不知道看哪儿。
 *   tilt 写 40 到 60，地平线和那圈蓝边就进来了，比正对着往下看好看得多；离得越近歪得越多。
 *   线和灯在夜里那一面才亮。太阳放在镜头侧后方就没有夜，放到侧前方，一半白天一半夜，最好看。
 *   收尾退到球在画面里占七成，太阳刚好在边上露一线。
 * 说古代的事把 city 写 0：那时候没有电灯。不画国界，也别往上加；要圈一块地方，用点铺满它。
 * 地图用的是 Natural Earth（公有领域，不用署名），海岸线精到十几公里，贴近了自己补碎的边；画面横着至少要装下一千公里，再近就糊。大气画得比真的厚一倍，不然看不见。
 * 多花多少：1080p 整屏都是地球，几年前的游戏显卡每帧 4 毫秒；线几十条、点两千个以内不用算。
 */
import type * as THREE from 'three';
import {AIR_GLSL} from './air';
import {add, clamp01, mix, scale, seededRandom, type V3} from './maths';
import type {Light, Stage} from './types';

export const GLOBE_PICTURES = ['earth.jpg', 'earthmap.png'];
export const GLOBE = 100;
type Spot = [lat: number, lon: number];
export type GlobeLine = {path: Spot[]; from: number; to: number; /** 中间拱起来多高。不写是贴着地 */ high?: number; color?: V3; /** 画面上多粗，像素（1080p） */ thick?: number};
export type GlobeDot = {at: Spot; when: number; /** 画面上多大，像素（1080p） */ size?: number; color?: V3};

/** 太空里的光：没有天光，只有太阳。sun 用 sunOver 写 */
export const SPACE_LIGHT: Light = {sun: [0, 0, 1], sunColor: [2.6, 2.45, 2.25], zenith: [0.0004, 0.0006, 0.0012], horizon: [0.0006, 0.0009, 0.0018], glow: [0, 0, 0], fog: 0};
export function onGlobe(lat: number, lon: number, high = 0): V3 {
  const [a, b, r] = [(lat * Math.PI) / 180, (lon * Math.PI) / 180, GLOBE + high];
  return [r * Math.cos(a) * Math.sin(b), r * Math.sin(a), r * Math.cos(a) * Math.cos(b)];
}
/** 太阳正照着哪儿：北半球夏天纬度写 20，冬天写 -20；经度比要看的地方往西，那里就是傍晚 */
export const sunOver = (lat: number, lon: number): V3 => scale(onGlobe(lat, lon), 1 / GLOBE);
/** 对着 lat、lon 那一点看：离它 away 远（半径是 100），从正上方往后歪 tilt 度，heading 是画面上方朝哪（0 朝北，90 朝东）。aside 把球往画面右边推几度，给左边的字让地方 */
export function overGlobe({lat, lon, away, tilt = 0, heading = 0, aside = 0}: {lat: number; lon: number; away: number; tilt?: number; heading?: number; aside?: number}): {eye: V3; look: V3; up: V3} {
  const [a, b, h, k] = [lat, lon, heading, tilt].map(x => (x * Math.PI) / 180) as [number, number, number, number];
  const out: V3 = [Math.cos(a) * Math.sin(b), Math.sin(a), Math.cos(a) * Math.cos(b)], north: V3 = [-Math.sin(a) * Math.sin(b), Math.cos(a), -Math.sin(a) * Math.cos(b)], east: V3 = [Math.cos(b), 0, -Math.sin(b)];
  const ahead = add(scale(north, Math.cos(h)), scale(east, Math.sin(h))), look = scale(out, GLOBE);
  const right = add(scale(east, Math.cos(h)), scale(north, -Math.sin(h))), eye = add(look, add(scale(out, away * Math.cos(k)), scale(ahead, -away * Math.sin(k))));
  return {look: add(look, scale(right, -away * Math.tan((aside * Math.PI) / 180))), eye, up: add(scale(ahead, Math.cos(k)), scale(out, Math.sin(k)))};
}
const apart = ([a, b]: Spot, [c, d]: Spot) => { const [p, q] = [onGlobe(a, b), onGlobe(c, d)]; return Math.acos(Math.max(-1, Math.min(1, (p[0] * q[0] + p[1] * q[1] + p[2] * q[2]) / GLOBE ** 2))); };
/** 从 seeds 起往外传：近的先亮，每过同样长的时间，亮着的翻一倍 */
export function spreading(spots: Spot[], seeds: Spot[], {from, to, ...look}: {from: number; to: number} & Omit<GlobeDot, 'at' | 'when'>): GlobeDot[] {
  const random = seededRandom(spots.length), far = spots.map(at => ({at, far: Math.min(...seeds.map(seed => apart(at, seed))) * (0.55 + 0.9 * random())})).sort((a, b) => a.far - b.far);
  return far.map(({at}, i) => ({...look, at, when: mix(from, to, Math.log2(1 + i) / Math.log2(1 + far.length))}));
}
/** 在陆地上撒 count 个点，人多的地方撒得多。同一部片子每次都一样 */
export function globeSpots({pictures, seed}: Pick<Stage, 'pictures' | 'seed'>, count: number): Spot[] {
  const image = pictures.earthmap?.image as CanvasImageSource | undefined, [w, h] = [720, 360], pen = new OffscreenCanvas(w, h).getContext('2d', {willReadFrequently: true})!;
  if (image) pen.drawImage(image, 0, 0, w, h);
  const {data} = pen.getImageData(0, 0, w, h), random = seededRandom(seed + count), spots: Spot[] = [];
  for (let tries = 0; spots.length < count && tries < count * 400; tries += 1) {
    const [x, y] = [Math.floor(random() * w), Math.floor(random() * h)], i = (y * w + x) * 4, lat = ((y + random()) / h - 0.5) * 180;   // 图是倒着存的，第一行是南极
    if (data[i]! > 150 && random() < (0.02 + data[i + 1]! / 60) * Math.cos((lat * Math.PI) / 180) && lat > -56) spots.push([lat, ((x + random()) / w - 0.5) * 360]);
  }
  return spots;
}

/** 云：一团团卷过的噪声，南北半球转的方向相反。启动时算一次，三分之一秒 */
function bakeClouds(three: typeof THREE, seed: number) {
  const [w, h] = [1024, 512], random = seededRandom(seed + 5), N = 32, grid = Float32Array.from({length: N * N * N}, random), out = new Uint8Array(w * h);
  const at = (x: number, y: number, z: number) => {
    const [i, j, k] = [Math.floor(x), Math.floor(y), Math.floor(z)]; let [u, v, s] = [x - i, y - j, z - k];
    u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); s = s * s * (3 - 2 * s);
    const a = (i & 31), b = ((i + 1) & 31), c = (j & 31) * N, d = ((j + 1) & 31) * N, e = (k & 31) * N * N, f = ((k + 1) & 31) * N * N;
    const low = (grid[a + c + e]! * (1 - u) + grid[b + c + e]! * u) * (1 - v) + (grid[a + d + e]! * (1 - u) + grid[b + d + e]! * u) * v, top = (grid[a + c + f]! * (1 - u) + grid[b + c + f]! * u) * (1 - v) + (grid[a + d + f]! * (1 - u) + grid[b + d + f]! * u) * v;
    return low * (1 - s) + top * s;
  };
  const storms = Array.from({length: 9}, (_, i) => { const lat = (i % 2 ? -1 : 1) * (i < 4 ? 12 + 9 * random() : 38 + 20 * random()); return {at: scale(onGlobe(lat, random() * 360), 1 / GLOBE), turn: Math.sign(lat) * (i < 4 ? 3.4 : 2.2), wide: i < 4 ? 160 : 46}; });
  for (let j = 0; j < h; j += 1) for (let i = 0; i < w; i += 1) {
    const lat = ((j + 0.5) / h - 0.5) * Math.PI, lon = ((i + 0.5) / w - 0.5) * 2 * Math.PI;
    let [x, y, z] = [Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon)], spin = 0;
    for (const {at: [a, b, c], turn, wide} of storms) {
      const near = a * x + b * y + c * z; if (near < 0.9) continue;
      const k = Math.exp(-(1 - near) * 2 * wide), r = k * turn, [p, q] = [Math.cos(r), Math.sin(r)], rest = near * (1 - p);
      [x, y, z] = [x * p + (b * z - c * y) * q + a * rest, y * p + (c * x - a * z) * q + b * rest, z * p + (a * y - b * x) * q + c * rest]; spin = Math.max(spin, k);
    }
    const u = at(x * 3 + 9, y * 3 + 3, z * 3) - 0.5, v = at(x * 3 + 2, y * 3 + 19, z * 3 + 7) - 0.5, [a, b, c] = [x + 0.55 * u, y * 1.7 + 0.45 * v, z + 0.55 * (u + v)];
    const big = at(a * 2.6 + 4, b * 2.6 + 4, c * 2.6 + 4) * 0.62 + at(a * 5.5, b * 5.5, c * 5.5) * 0.38, mid = at(a * 11, b * 11, c * 11) * 0.6 + at(a * 23, b * 23, c * 23) * 0.4, fine = at(a * 47, b * 47, c * 47);
    const belt = 0.1 * Math.exp(-(((lat - 0.08) * 7) ** 2)) - 0.13 * Math.exp(-(((Math.abs(lat) - 0.42) * 5) ** 2)) + 0.07 * Math.exp(-(((Math.abs(lat) - 0.95) * 4) ** 2));   // 赤道一圈多云，副热带是晴的
    out[j * w + i] = 255 * clamp01((big * 0.6 + mid * 0.36 + fine * 0.18 - 0.585 + belt + 0.12 * spin * mid) / 0.3);
  }
  const map = new three.DataTexture(out, w, h, three.RedFormat);
  map.wrapS = three.RepeatWrapping; map.magFilter = three.LinearFilter; map.minFilter = three.LinearMipmapLinearFilter; map.generateMipmaps = true; map.anisotropy = 8; map.needsUpdate = true;
  return map;
}

const COMMON = /* glsl */ `${AIR_GLSL}
/** 从高 h（以大气一层的厚度为 1）朝 mu 那个方向走出大气，一共穿过多少空气。X 是球半径除以这层厚度 */
float airAlong(float X, float h, float mu){
  float c = sqrt(1.5708*(X + h)), up = c/((c - 1.)*abs(mu) + 1.)*exp(-h);
  if (mu >= 0.) return up;
  float low = sqrt(max(1. - mu*mu, 0.))*(X + h);
  return 2.*sqrt(1.5708*low)*exp(min(X - low, 30.)) - up;
}
const vec3 BLUE = vec3(.055, .125, .29); const float THIN = .0030;`;

export function createGlobe(stage: Stage, {lines = [], dots = []}: {lines?: GlobeLine[]; dots?: GlobeDot[]} = {}) {
  const {three, air, noise} = stage, [ground, map] = [stage.pictures.earth, stage.pictures.earthmap].map(one => {
    const mine = (one ?? noise).clone();
    mine.wrapS = three.RepeatWrapping; mine.generateMipmaps = true; mine.minFilter = three.LinearMipmapLinearFilter; mine.anisotropy = 8; mine.needsUpdate = true;
    return mine;
  }) as [THREE.Texture, THREE.Texture];
  map.colorSpace = three.NoColorSpace;
  const clouds = bakeClouds(three, stage.seed);
  const uniforms = {...air.uniforms, uGround: {value: ground}, uMap: {value: map}, uClouds: {value: clouds}, uNoise: {value: noise}, uLit: {value: 1}, uCover: {value: 0.7}, uNow: {value: 0}, uGlow: {value: 0}, uPixels: {value: new three.Vector2(1920, 1080)}};
  const surface = new three.ShaderMaterial({
    uniforms,
    vertexShader: 'varying vec3 vOn; varying vec3 vAt; void main(){ vOn = position; vec4 p = modelMatrix*vec4(position, 1.); vAt = p.xyz; gl_Position = projectionMatrix*viewMatrix*p; }',
    fragmentShader: /* glsl */ `${COMMON}
      uniform sampler2D uGround; uniform sampler2D uMap; uniform sampler2D uClouds; uniform sampler2D uNoise; uniform float uLit; uniform float uCover; varying vec3 vOn; varying vec3 vAt;
      vec4 grain(vec3 p, vec3 n){ vec3 w = pow(abs(n), vec3(4.)); w /= w.x + w.y + w.z; return texture2D(uNoise, p.zy)*w.x + texture2D(uNoise, p.xz)*w.y + texture2D(uNoise, p.xy)*w.z; }
      void main(){
        vec3 n = normalize(vOn), v = normalize(cameraPosition - vAt), dx = dFdx(n), dy = dFdy(n);
        float flat_ = max(dot(n.xz, n.xz), 1e-5), side = sqrt(flat_);
        vec2 uv = vec2(atan(n.x, n.z)/6.2831853, asin(clamp(n.y, -1., 1.))/3.14159265) + .5;
        // 经度绕一圈回到头的那条缝上，差分会跳，自己从法线算
        vec2 gx = vec2((n.z*dx.x - n.x*dx.z)/flat_/6.2831853, dx.y/side/3.14159265), gy = vec2((n.z*dy.x - n.x*dy.z)/flat_/6.2831853, dy.y/side/3.14159265);
        float foot = max(length(gx), length(gy)), close = smoothstep(.0009, .0002, foot);              // foot：一个像素盖住整圈的几分之几
        vec4 rough = grain(n*7., n), fine = mix(grain(n*31., n), grain(vec3(n.y - n.x*.6, n.z + n.y*.4, n.x)*17.3 + .37, n.yzx), .5);   // 两层错开，看不出一格一格重复
        vec4 marks = textureGrad(uMap, uv, gx, gy); float tight = smoothstep(.00012, .00003, foot);          // 贴得很近：地图不够细了，海岸和地面补上更碎的
        vec4 tiny = tight > 0. ? grain(n*113. + .21, n) : vec4(.5);
        float crisp = clamp(foot*4096.*.6, .10, .5), land = smoothstep(.5 - crisp, .5 + crisp, marks.r + (fine.b - .5)*.22*close + (tiny.r - .5)*.42*tight);

        // ---------- 云：远看用烘好的一张，近了补上细的
        vec2 drift = vec2(uTime*.00016, 0.);
        float over = textureGrad(uClouds, uv + drift, gx, gy).r; over = clamp(over + (fine.g*.6 + rough.b*.4 - .5)*.7*close*smoothstep(.02, .3, over), 0., 1.);
        float cloud = smoothstep(.10, .85, over)*uCover;
        float mu = dot(n, uSun), day = smoothstep(-.10, .16, mu), sunk = airAlong(1./THIN, 0., mu);
        vec3 light = uSunColor*exp(-(BLUE + vec3(.02, .05, .035))*min(sunk, 60.)*.85)*max(mu, 0.);       // 贴着晨昏线，光穿过的空气厚，发红

        // ---------- 白天：陆地按图上的颜色压深，海是深蓝，太阳照着的那一小块反光
        vec3 paint = textureGrad(uGround, uv, gx, gy).rgb; paint = mix(paint, textureLod(uGround, uv, 3.).rgb, .7*tight); float gray = dot(paint, vec3(.3, .6, .1));
        vec3 soil = max(mix(vec3(gray), paint, 1.22), 0.); soil = pow(soil, vec3(1.7))*vec3(.86, .94, .74)*mix(1., .74 + .52*fine.g, .25 + .75*close)*(1. + (tiny.g - .5)*.55*tight);
        vec3 deep = vec3(.006, .026, .068)*(.55 + 2.2*gray*gray) + vec3(.004, .035, .045)*smoothstep(.02, .45, marks.r)*(1. - land);
        vec3 towards = normalize(uSun + v); float shine = pow(max(dot(n, towards), 0.), 70.)*.09 + pow(max(dot(n, towards), 0.), 14.)*.03;
        vec2 aside = vec2(dot(uSun, normalize(vec3(n.z, 0., -n.x)))/side, 0.)*.0016 + vec2(0., uSun.y - n.y*mu)*.0016;
        float under = smoothstep(.1, .85, textureGrad(uClouds, uv + drift + aside, gx, gy).r)*uCover, puffy = clamp((over - textureGrad(uClouds, uv + drift + aside*.7, gx, gy).r)*2.4, -.5, .8);
        vec3 lit = mix(deep, soil, land)*light*(1. - .62*under) + light*shine*(1. - land)*(1. - cloud);
        lit = mix(lit, vec3(.78)*(light*(.72 + .5*puffy) + uSunColor*vec3(.012, .02, .04)*day), cloud);

        // ---------- 夜里：一点月光，再加城市。远看是一片光晕，近看一粒一粒，云盖住的地方灯晕开
        vec3 moon = vec3(.50, .70, 1.)*.05; lit += (1. - day)*mix(mix(vec3(.05, .10, .22), soil*1.5 + .16, land)*moon, moon*(.55 + 1.1*puffy), cloud*.75);
        float town = pow(marks.g, 1.45), near = smoothstep(.00016, .00003, foot);
        if (near > 0.) {
          vec2 q = uv*vec2(18000., 9000.), id = floor(q); vec3 r = fract(vec3(id.xyx)*vec3(.1031, .1030, .0973)); r += dot(r, r.yzx + 33.33); r = fract((r.xxy + r.yzz)*r.zyx);
          float street = pow(1. - abs(fine.g*2. - 1.), 5.) + pow(1. - abs(fine.b*2. - 1.), 6.);
          town *= mix(1., smoothstep(.36, .06, length(fract(q) - .2 - .6*r.xy))*r.z*r.z*7. + street*.6, near*.85);
        }
        float wake = smoothstep(0., .22, uLit*1.25 - .25*rough.g - .75*fine.a*.6 - .1);                  // 一片一片地亮起来
        float haze = pow(textureLod(uMap, uv, clamp(log2(foot*4096.), 0., 9.) + 2.5).g, 1.25)*.30, wide = textureLod(uMap, uv, clamp(log2(foot*4096.), 0., 9.) + 4.).g;
        vec3 lamp = mix(vec3(1., .46, .15), vec3(1., .74, .42), smoothstep(.2, .9, marks.g + (rough.r - .5)*.8));
        lit += lamp*((town*3.4 + haze)*(1. - .85*cloud) + wide*cloud*.5)*wake*step(.001, uLit)*(1. - smoothstep(-.14, .02, mu));
        gl_FragColor = vec4(lit, 1.);
      }`,
  });
  const ball = new three.Mesh(new three.SphereGeometry(GLOBE, 256, 160), surface);

  // ------------------------------------------------------------ 大气：球外面套一层，每个像素沿着视线走一遍，太阳照得到的地方才发蓝
  const TOP = 1.032, shell = new three.Mesh(new three.SphereGeometry(GLOBE * TOP * 1.004, 128, 80), new three.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, side: three.BackSide, blending: three.CustomBlending, blendSrc: three.OneFactor, blendDst: three.OneMinusSrcAlphaFactor,
    vertexShader: 'varying vec3 vAt; void main(){ vec4 p = modelMatrix*vec4(position, 1.); vAt = p.xyz; gl_Position = projectionMatrix*viewMatrix*p; }',
    fragmentShader: /* glsl */ `${COMMON}
      varying vec3 vAt; uniform mat4 projectionMatrix; const float R = ${GLOBE.toFixed(1)}, TOP = ${TOP}, LID = 1.0006;
      void main(){
        vec3 eye = cameraPosition/R, ray = normalize(vAt - cameraPosition); float b = -dot(eye, ray); vec3 close = eye + ray*b; float q2 = dot(close, close);
        if (q2 > TOP*TOP) discard;
        float half_ = sqrt(TOP*TOP - q2), from = max(b - half_, 0.), to = b + half_; if (q2 < 1. && b > 0.) to = b - sqrt(1. - q2);
        // 这一层深浅照视线走到的那一点写：站在球和镜头之间的东西挡得住它，贴着地的云和线照样蒙在里面
        float hit = b - sqrt(max(LID*LID - q2, 0.)), stop_ = q2 < LID*LID && b > 0. ? max(hit - fwidth(hit)*1.5, 0.) : to; vec4 deep = projectionMatrix*viewMatrix*vec4((eye + ray*stop_)*R, 1.);
        gl_FragDepth = clamp(.5*deep.z/deep.w + .5, 0., 1.);
        const int STEPS = 12; float dt = (to - from)/float(STEPS), seen = 0., c = dot(ray, uSun);
        vec3 sum = vec3(0.); float dust = 0.;
        for (int i = 0; i < STEPS; i++) {
          vec3 p = eye + ray*(from + (float(i) + .5)*dt); float r = length(p), h = max(r - 1., 0.)/THIN, thick = exp(-h)*dt/THIN, mu = dot(p, uSun)/r;
          float shade = mu < 0. ? smoothstep(.992, 1.004, r*sqrt(max(1. - mu*mu, 0.))) : 1.;                                        // 球自己挡住太阳
          seen += thick*.5;
          if (shade > 0.) { vec3 left = exp(-(BLUE + vec3(.012, .035, .006))*(min(airAlong(1./THIN, h, mu), 80.) + seen)); sum += left*thick*shade; dust += dot(left, vec3(.33))*exp(-h*1.6)*dt/THIN*shade; }
          seen += thick*.5;
        }
        vec3 glow = uSunColor*(sum*BLUE*.125*(1. + c*c) + dust*vec3(1., .86, .68)*.10*pow(max(c, 0.), 24.));
        float veil = 1. - exp(-seen*.075);
        glow += vec3(.016, .034, .078)*veil;                                                                                       // 夜里那一面也有一线蓝边
        gl_FragColor = vec4(glow, 1. - exp(-seen*.12));
      }`,
  }));
  shell.renderOrder = 2;

  // ------------------------------------------------------------ 线：沿球面最短的路，永远正对镜头，画面上一样粗
  const spots: number[] = [], next: number[] = [], info: number[] = [], tint: number[] = [], faces: number[] = [];
  for (const {path, from, to, high = 0, color = [2.6, 1.35, 0.42], thick = 3.2} of lines) {
    const legs = path.slice(1).map((spot, i) => apart(path[i]!, spot)), long = legs.reduce((a, b) => a + b, 0), points: V3[] = [];
    legs.forEach((far, i) => {
      const [a, b] = [onGlobe(...path[i]!), onGlobe(...path[i + 1]!)], steps = Math.max(2, Math.ceil(far * 57.3 / 1.2)), wave = Math.max(Math.sin(far), 1e-5);
      for (let k = i ? 1 : 0; k <= steps; k += 1) { const u = k / steps; points.push(add(scale(a, Math.sin((1 - u) * far) / wave), scale(b, Math.sin(u * far) / wave))); }
    });
    for (let k = 0; k < 3; k += 1) { const was = points.map(p => p); for (let i = 1; i < points.length - 1; i += 1) points[i] = scale(add(add(was[i - 1]!, scale(was[i]!, 2)), was[i + 1]!), 0.25); }   // 拐弯磨圆
    for (let i = 1; i < points.length - 1; i += 1) points[i] = scale(points[i]!, GLOBE / Math.hypot(...points[i]!));
    const run = points.map((_, i) => i / (points.length - 1)), raised = points.map((p, i) => scale(p, 1 + (0.14 + high * Math.sin(Math.PI * run[i]!)) / GLOBE)), first = spots.length / 3;
    raised.forEach((p, i) => {
      const [a, b] = [raised[Math.max(0, i - 1)]!, raised[Math.min(raised.length - 1, i + 1)]!];
      for (const side of [-1, 1]) { spots.push(...p); next.push(b[0] - a[0], b[1] - a[1], b[2] - a[2]); info.push(side, mix(from, to, run[i]!), run[i]! * long * GLOBE, thick); tint.push(...color); }
      if (i) { const k = first + i * 2; faces.push(k - 2, k - 1, k, k, k - 1, k + 1); }
    });
  }
  const glowing = {uniforms, transparent: true, depthWrite: false, blending: three.CustomBlending, blendSrc: three.OneFactor, blendDst: three.OneFactor, side: three.DoubleSide};
  const cords = new three.Mesh(new three.BufferGeometry(), new three.ShaderMaterial({...glowing,
    vertexShader: /* glsl */ `attribute vec3 aNext; attribute vec4 aInfo; attribute vec3 aTint; uniform vec2 uPixels; varying vec4 vInfo; varying vec3 vTint;
      void main(){
        vInfo = aInfo; vTint = aTint;
        vec4 here = projectionMatrix*viewMatrix*vec4(position, 1.), there = projectionMatrix*viewMatrix*vec4(position + normalize(aNext)*.05, 1.);
        vec2 way = (there.xy/there.w - here.xy/here.w)*vec2(uPixels.x/uPixels.y, 1.); way /= max(length(way), 1e-6);
        gl_Position = here + vec4(vec2(-way.y*uPixels.y/uPixels.x, way.x)*aInfo.x*aInfo.w*3./1080.*here.w, 0., 0.);
      }`,
    fragmentShader: /* glsl */ `uniform float uNow; uniform float uGlow; varying vec4 vInfo; varying vec3 vTint;
      void main(){
        float age = uNow - vInfo.y; if (age < 0.) discard;
        float x = abs(vInfo.x)*3., core = exp(-x*x*2.2), soft = exp(-x*1.5)*.16*(1. - x/3.), fresh = exp(-age*2.2), head = exp(-age*16.);
        float word = pow(max(sin(vInfo.z*.42 - uNow*5.), 0.), 22.)*step(.5, age);                          // 沿着线跑的一小截光
        gl_FragColor = vec4(vTint*((core + soft)*(.30 + .9*fresh + .7*word + uGlow) + core*head*3.), 1.);
      }`}));
  cords.geometry.setAttribute('position', new three.Float32BufferAttribute(spots, 3)); cords.geometry.setAttribute('aNext', new three.Float32BufferAttribute(next, 3)); cords.geometry.setAttribute('aInfo', new three.Float32BufferAttribute(info, 4)); cords.geometry.setAttribute('aTint', new three.Float32BufferAttribute(tint, 3));
  cords.geometry.setIndex(faces);

  const shape = new three.InstancedBufferGeometry(), many = (values: number[], n: number) => new three.InstancedBufferAttribute(new Float32Array(values), n);
  shape.setAttribute('position', new three.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3)); shape.setIndex([0, 1, 2, 2, 1, 3]);
  shape.setAttribute('aSpot', many(dots.flatMap(({at}) => onGlobe(...at, 0.2)), 3)); shape.setAttribute('aInfo', many(dots.flatMap(({when, size = 7}) => [when, size]), 2)); shape.setAttribute('aTint', many(dots.flatMap(({color = [2.8, 1.7, 0.7]}) => color), 3));
  shape.instanceCount = dots.length;
  const lamps = new three.Mesh(shape, new three.ShaderMaterial({...glowing,
    vertexShader: /* glsl */ `attribute vec3 aSpot; attribute vec2 aInfo; attribute vec3 aTint; uniform vec2 uPixels; uniform float uNow; varying vec2 vOn; varying vec3 vTint; varying float vAge;
      void main(){
        vOn = position.xy; vTint = aTint; vAge = uNow - aInfo.x;
        float pop = smoothstep(0., .12, vAge)*(1. + 1.6*exp(-max(vAge, 0.)*5.)); vec4 here = projectionMatrix*viewMatrix*vec4(aSpot, 1.);
        gl_Position = vAge < 0. ? vec4(2., 2., 2., 1.) : here + vec4(position.xy*vec2(uPixels.y/uPixels.x, 1.)*aInfo.y*2.2/1080.*pop*here.w, 0., 0.);
      }`,
    fragmentShader: 'varying vec2 vOn; varying vec3 vTint; varying float vAge; void main(){ float r = length(vOn)*2.2, on = smoothstep(1.15, .75, r)*.8 + exp(-r*2.2)*.35*(1. - smoothstep(1.6, 2.2, r)); gl_FragColor = vec4(vTint*on*(.38 + 1.5*exp(-vAge*2.4)), 1.); }'}));
  for (const [order, one] of [[3, cords], [4, lamps]] as const) { one.frustumCulled = false; one.renderOrder = order; }
  const size = new three.Vector2();
  ball.onBeforeRender = renderer => { const target = renderer.getRenderTarget(); if (target) uniforms.uPixels.value.set(target.width, target.height); else uniforms.uPixels.value.copy(renderer.getDrawingBufferSize(size)); };
  return {
    ball, objects: [ball, shell, ...(lines.length ? [cords] : []), ...(dots.length ? [lamps] : [])],
    update(t: number, {city = 1, clouds: cover = 0.7, glow = 0}: {city?: number; clouds?: number; glow?: number} = {}) { uniforms.uNow.value = t; uniforms.uGlow.value = glow; uniforms.uLit.value = city; uniforms.uCover.value = cover; },
    dispose() { for (const one of [ball, shell, cords, lamps]) { one.geometry.dispose(); (one.material as THREE.Material).dispose(); } for (const one of [ground, map, clouds]) one.dispose(); },
  };
}
