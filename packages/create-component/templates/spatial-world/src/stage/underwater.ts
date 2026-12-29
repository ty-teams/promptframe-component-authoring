/**
 * 水面上下来回穿：扎进水、在水下仰看水面、再冲出来。和 sea.ts 一起用，水面在 y = 0，一个单位是一米。
 *
 *   const swell = createSwell({height: .3, from: 120});
 *   // look：水里的雾、光柱，还有镜头穿过水面那几帧的白沫。水上要云，就把 createBillow 交给 above
 *   extras: stage => ({volume: createUnderwater<Path>(stage, {swell, clear: 32, above: createBillow(…)})})
 *   // build
 *   const sea = createSea(stage, {swell, under: true});                           // 从底下看水面
 *   const reef = createSolids(stage, {…, surface: `…; ${SUNK_GLSL}`});            // 会到水下的东西都接上这一段：红光先没，身上晃着光纹
 *   const splash = createSplash(stage, {swell, track, from: 0, to: timeline.total, size: .3});
 *   // update
 *   splash.update(t);
 *
 * 什么时候穿水不用写：track 是主角每一刻在哪，cameraAt 是镜头每一刻在哪，和水面一比就知道，水花、气泡、白沫自己在那一刻出来。
 * 所以主角和镜头可以一先一后穿过去，跟在后面的镜头正好从它溅起来的水花里钻过去，最像真的。
 *
 * 好看在哪：
 *   太阳放在前方，高度角 30 到 45 度。出水时水珠逆着光发亮，水下抬头正好看见亮的那一圈。
 *   水下要有近的东西：海底、珊瑚、鱼群。只有一片蓝就看不出在走。看得多远改 clear，热带浅海 30 到 40，近岸 10 到 15。
 *   水下待够两秒再出来，眼睛要先适应暗。曝光跟着变：水下大约是水上的一倍半，换的那半秒慢慢过渡。
 *   跳起来的那段按 9.8 的重力走，水上和水下的路线用同一张表，速度才接得上。
 * 停在水线上：createUnderwater 里写 edge: .022，cameraAt 里写 near: 1.2。上半是水上，下半是水下，中间一道水边贴着镜头爬，镜头一出水，玻璃上还挂着一层水往下淌。
 *   看的是同一样东西的两面：露在外面的一小截，和藏在底下的一大截。让它从上到下穿过水线，离镜头二三十米；例子 samples/caisson.ts。
 *   眼睛停在水面上 .06 米：eye 的高度写 swell.heightAt(x, z, t)*.6 + .06，水自己在玻璃上一涨一落，那道线就是活的。浪高写 .3 到 .5，再大整个镜头一会儿进一会儿出。
 *   near 就是镜头玻璃离眼睛多远，比它近的东西画不出来。两边亮暗差得多，水下 clear 写近一点，底色会亮起来。
 *
 * 多花多少：1080p 新的游戏显卡，三条海豚加珊瑚、鱼群、海面一共 6 毫秒一帧，水花正多时 12 毫秒。水花按条数算，只给靠近镜头的几个加。
 * 不合适：站在岸边看清水底（water.ts）、暴风雨里的浪。
 */
import {add, scale, seededRandom, type V3} from './maths';
import {WATER_GLSL, type Swell} from './sea';
import {createSolids} from './solids';
import type {Path, Stage, Volume} from './types';

/** 沿着这条路走，什么时候穿过水面。go 是那一刻的速度，into 是往下扎还是往上冲 */
export type Crossing = {when: number; at: V3; go: V3; into: boolean};
export function crossings(track: (t: number) => V3, swell: Swell, from: number, to: number): Crossing[] {
  const high = (t: number) => { const [x, y, z] = track(t); return y - swell.heightAt(x, z, t, 3); };
  const found: Crossing[] = [];
  for (let t = from, was = high(t); t < to; t += 1 / 60) {
    const now = high(t + 1 / 60);
    if (was * now < 0) {
      let [a, b] = [t, t + 1 / 60];
      for (let i = 0; i < 12; i += 1) { const m = (a + b) / 2; if (high(m) * was > 0) a = m; else b = m; }
      const [p, q] = [track(b - 0.02), track(b + 0.02)];
      found.push({when: b, at: track(b), go: [(q[0] - p[0]) / 0.04, (q[1] - p[1]) / 0.04, (q[2] - p[2]) / 0.04], into: was > 0});
    }
    was = now;
  }
  return found;
}

/** 接在 surface 最后。水把红光先吃掉，太阳透过水面在东西身上晃出一张网 */
export const SUNK_GLSL = /* glsl */ `{
  float down = max(-vWorld.y, 0.);
  if (down > 0.) {
    vec2 q = vWorld.xz - uSun.xz/max(uSun.y, .25)*vWorld.y;
    float a = texture2D(uNoise, q*.047 + uTime*vec2(.011, .008)).g, b = texture2D(uNoise, q.yx*.059 - uTime*vec2(.009, .013)).g;
    float c = texture2D(uNoise, q*.11 - uTime*vec2(.016, .007)).g, web = pow(clamp(1. - abs(a - b)*5., 0., 1.), 4.) + .6*pow(clamp(1. - abs(b - c)*5., 0., 1.), 4.);
    albedo *= exp(-down*vec3(.105, .024, .02));
    glow += albedo*uSunColor*max(n.y*.75 + .25, 0.)*web*2.4*smoothstep(0., .6, down)*exp(-down*.05);
  }
}`;

const unit = (v: V3): V3 => scale(v, 1 / Math.hypot(...v));
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
/** 水边那道线：镜头玻璃上从左到右取几处，记住水有多高 */
const POSTS = 17;
/** 玻璃上这一点比水面高多少。x 是横着离正中几米 */
const EDGE_GLSL = /* glsl */ `
uniform sampler2D uGrain; uniform float uPost[${POSTS}]; uniform vec3 uGlass;   // uGlass：玻璃半宽、水边多厚、刚退下去的水还挂在玻璃上多高
float overWater(vec3 on, float x){
  float u = clamp(x/uGlass.x*.5 + .5, 0., .9999)*${POSTS - 1}.; int i = int(u);
  return on.y - mix(uPost[i], uPost[i + 1], u - float(i)) - (textureLod(uGrain, vec2(x*.35, uTime*.045), 0.).g - .5)*.03;
}`;
/** 水沿着玻璃往上爬：贴着线的地方，上面的天、下面的水都被拉弯；线上一道亮边、线下一道暗边，靠它才信真有一层玻璃 */
const RIM_GLSL = /* glsl */ `${EDGE_GLSL}
vec2 throughGlass(vec2 uv, out vec4 skin){
  vec2 n = uv*2. - 1.; vec3 to = uViewAhead + uViewAcross*n.x + uViewAbove*n.y;
  float wide = dot(uViewAcross, uViewAcross), tall = dot(uViewAbove, uViewAbove), x = n.x*sqrt(wide)*uClip.x;
  float high = overWater(uEye + to*uClip.x, x), s = high/(uGlass.y*(.7 + .6*textureLod(uGrain, vec2(x*.9 + .4, uTime*.07), 0.).b));
  vec2 up = vec2(uViewAcross.y/wide, uViewAbove.y/tall)*.5;                      // 往上看一点，画面上挪多少
  skin = vec4(0., 0., 0., 1.);
  if (high > 0. && high < uGlass.z) {                                            // 刚退下去的水挂成一条条往下淌
    float lag = high/uGlass.z, a = textureLod(uGrain, vec2(x*1.7, high*.22 + uTime*.35), 0.).g, b = textureLod(uGrain, vec2(x*4.1 + .3, high*.5 + uTime*.6), 0.).b, sheet = smoothstep(lag - .25, lag + .15, .25 + a*.9);
    uv += vec2(a - .5, b - .5)*vec2(.10, .16)*sheet*(1. - lag*.6);
    skin.a -= .16*sheet*smoothstep(.45, .8, b);
  }
  if (abs(s) > 1.4) return clamp(uv, .001, .999);
  float bend = 1. - smoothstep(0., 1., abs(s)); bend *= bend;
  uv += up*tan(.42*bend)*(high < 0. ? -1. : 1.);
  vec3 sky = skyColor(normalize(vec3(to.x, .11*length(to.xz), to.z)));
  float dark = .75*exp(-pow((s + .30)*3.2, 2.)), film = .85*exp(-pow((s - .12)*4.6, 2.)), glint = exp(-pow((s - .05)*9., 2.));
  skin = vec4(vec3(.004, .02, .022)*dark, skin.a*(1. - .7*dark));
  skin.rgb += sky*.5*glint;
  skin = vec4(skin.rgb*(1. - film) + (sky*.32 + vec3(.003, .014, .016))*film, skin.a*(1. - film));
  return clamp(uv, .001, .999);
}`;

/** 水里的雾和光柱，加上镜头穿过水面那几帧。clear 是水下看得到多远。edge 是水边那道线多厚（米），镜头要停在水线上才写，见文件开头 */
export function createUnderwater<P extends Path>(stage: Pick<Stage, 'three' | 'noise'>, {swell, clear = 32, above, edge}: {swell: Swell; clear?: number; above?: Volume<P>; edge?: number}): Volume<P> {
  const uniforms = {...above?.uniforms, uGrain: {value: stage.noise}, uHigh: {value: 9}, uClear: {value: clear}, uWash: {value: new stage.three.Vector2()}, ...(edge ? {uPost: {value: new Array<number>(POSTS).fill(-9)}, uGlass: {value: new stage.three.Vector3(1, edge, 0)}} : {})};
  const known = new WeakMap<Path, Crossing[]>();
  /** 镜头最前面那一点。先碰到水的是它，不是眼睛 */
  const front = (path: Path, t: number): V3 => { const {eye, look, near = 0.05} = path.cameraAt(t), way: V3 = [look[0] - eye[0], look[1] - eye[1], look[2] - eye[2]]; return add(eye, scale(way, near / Math.hypot(...way))); };
  /** 停在水线上时：玻璃上每一处水有多高，还有刚退下去的水挂到多高 */
  const wet = (path: Path, t: number) => {
    const {eye, look, up = [0, 1, 0], fov, near = 0.05} = path.cameraAt(t), ahead = unit(add(look, scale(eye, -1))), side = unit(cross(ahead, up)), over = cross(side, ahead), half = near * Math.tan((fov * Math.PI) / 360), wide = half * 1.9;
    const posts = uniforms.uPost!.value, middle = add(eye, scale(ahead, near)), steep = Math.sign(over[1]) * Math.max(Math.abs(over[1]), 0.2);
    for (let i = 0; i < POSTS; i += 1) {
      const from = add(middle, scale(side, ((i / (POSTS - 1)) * 2 - 1) * wide));
      let [s, high] = [0, 0];
      for (let k = 0; k < 2; k += 1) { high = swell.heightAt(from[0] + over[0] * s, from[2] + over[2] * s, t); s = Math.min(half, Math.max(-half, (high - from[1]) / steep)); }
      posts[i] = high;
    }
    const level = (when: number) => { const [x, y, z] = front(path, when); return swell.heightAt(x, z, when, 1) - y; }, now = level(t);
    let film = 0;
    for (let k = 1; k <= 9; k += 1) { const ago = k * 0.09; if (t > ago) film = Math.max(film, Math.min(level(t - ago), half * 1.2) - Math.max(now, -half * 1.2) - half * 2.2 * (ago / 0.85) ** 1.5); }
    uniforms.uGlass!.value.set(wide, edge!, film > 0.004 ? film : 0);
    return half * 1.3 + 0.3;
  };
  const sunken = edge ? 'overWater(eye + ray*uClip.x/max(dot(ray, uForward), .2), dot(ray, uViewAcross)/length(uViewAcross)*uClip.x/max(dot(ray, uForward), .2)) < 0.' : 'uHigh + ray.y*uClip.x/max(dot(ray, uForward), .2) < 0.';
  return {
    uniforms, ...(edge ? {glass: RIM_GLSL} : {}),
    glsl: /* glsl */ `
      ${above ? above.glsl.replace('vec4 marchVolume(', 'vec4 marchAbove(') : ''}
      ${WATER_GLSL}
      ${edge ? EDGE_GLSL : 'uniform sampler2D uGrain;'} uniform float uHigh; uniform float uClear; uniform vec2 uWash;
      vec4 marchVolume(vec3 eye, vec3 ray, float stop, float jitter){
        bool sunk = ${sunken};           // 一格画面可以一半在水里一半在水上
        vec4 seen = ${above ? 'sunk ? vec4(0., 0., 0., 1.) : marchAbove(eye, ray, stop, jitter)' : 'vec4(0., 0., 0., 1.)'};
        if (sunk) {
          float end = min(stop, uClear*2.), dt = end/20., t = ${edge ? 'uClip.x + ' : ''}dt*jitter, sum = 0.;
          vec3 down = normalize(vec3(uSun.x, uSun.y*1.7, uSun.z));                 // 光进了水更陡
          for (int i = 0; i < 20; i++) {
            vec3 p = eye + ray*t; t += dt;
            if (p.y > -.05) break;
            vec2 s = (p.xz - down.xz/down.y*p.y)/uClear;
            float a = textureLod(uGrain, s*.9 + uTime*vec2(.010, .006), 0.).g, b = textureLod(uGrain, s.yx*1.6 - uTime*vec2(.013, .008), 0.).g;
            sum += smoothstep(.5, .74, a*.6 + b*.5)*exp(p.y*.05 - t*1.1/uClear);
          }
          float keep = exp(-stop*1.2/uClear), ahead = .3 + 1.5*pow(max(dot(ray, down), 0.), 3.);
          seen = vec4(waterAt(ray, -eye.y)*(1. - keep) + vec3(.16, .6, .52)*uSunColor.g*sum*dt/uClear*.6*ahead, keep);
        }
        float age = uWash.x, span = uWash.y > 0. ? .6 : .38;
        if (age < span) {                                                          // 镜头刚穿过水面：扎下去是一片白沫往上翻，冲出来是一层水往下淌
          vec2 p = (vUv - .5)*vec2(1.78, 1.);
          p = uWash.y > 0. ? p*.62 - vec2(0., age*1.1) : vec2(p.x*1.3, p.y*.2 + age*.9);
          float foam = texture2D(uGrain, p).g*.5 + texture2D(uGrain, p*2.3 + .3).b*.32 + texture2D(uGrain, p*5.1 + .7).b*.18;
          float edge = mix(uWash.y > 0. ? .2 : .3, .82, pow(age/span, .7)), over = smoothstep(edge, edge + .2, foam);
          vec3 white = (uHorizon*.75 + uSunColor*.2)*(uWash.y > 0. ? vec3(.5, .92, .92)*(.08 + 1.5*foam) : vec3(.62, .8, .84)*(.3 + 1.1*foam));
          over *= uWash.y > 0. ? 1. : .5;
          seen = vec4(mix(seen.rgb, white, over), seen.a*(1. - over));
        }
        return seen;
      }`,
    update(path, t) {
      const {eye} = path.cameraAt(t);
      if (!known.has(path)) known.set(path, crossings(when => front(path, when), swell, 0, path.timeline.total));
      const deep = edge ? wet(path, t) : 0.5;
      const last = edge ? undefined : known.get(path)!.filter(one => one.when <= t).pop();
      uniforms.uHigh.value = eye[1] - swell.heightAt(eye[0], eye[2], t);
      uniforms.uWash.value.set(last ? t - last.when : 99, last?.into ? 1 : -1);
      const high = above?.update(path, t) ?? false;
      return high || uniforms.uHigh.value < deep || uniforms.uWash.value.x < 0.6;
    },
    dispose: () => above?.dispose?.(),
  };
}

/** 主角穿过水面时的水花、身上往下掉的水、水面上摊开的一片白沫、带进水里的气泡。track 是它的中心，size 是它身子的半径 */
export function createSplash(stage: Stage, {swell, track, from, to, size}: {swell: Swell; track: (t: number) => V3; from: number; to: number; size: number}) {
  const {three} = stage;
  const random = seededRandom(stage.seed + 31);
  const round = () => { const a = random() * Math.PI * 2; return [Math.cos(a), Math.sin(a)] as const; };
  const [DROPS, BUBBLES, RIMS, SLICES, LASTS] = [1900, 520, 7, 22, 4.8];
  const DOTS = RIMS * SLICES;
  const [dropShape, bubbleShape] = [new three.IcosahedronGeometry(1, 1), new three.IcosahedronGeometry(1, 2)];
  // 每穿一次水是一份，轮到它才画
  const bursts = crossings(track, swell, from, to).map(({when, at, go, into}) => {
    const drops = Array.from({length: DROPS}, () => {
      const [c, s] = round(), wild = random(), hard = Math.min(1.4, Math.hypot(...go) / 8), wide = Math.sqrt(size / 0.25);
      // 扎进去是一圈水往外翻；冲出来一半跟着身子往上带，一半过后才从身上滴下来
      const late = !into && random() < 0.45, born = when + (late ? 0.6 * random() : 0.14 * random() ** 1.5);
      const start = late ? track(born) : at, out = (into ? 0.5 + 2.6 * wild ** 1.5 : late ? 0.35 * wild : 0.3 + 1.7 * wild) * hard * wide;
      const carried = into ? 0.22 : late ? 0.55 + 0.35 * random() : 0.2 + 0.55 * random();
      const up = into ? (1.2 + 5.6 * random() ** 1.9) * hard : late ? go[1] * carried * (1 - (born - when) * 1.2) : go[1] * carried + 1.2 * random();
      return {
        born, size: size * (0.009 + 0.03 * random() ** 5),
        start: [start[0] + c * size * (0.5 + 0.7 * random()), start[1] + (late ? size * (random() - 0.6) : 0), start[2] + s * size * (0.5 + 0.7 * random())] as V3,
        go: [go[0] * carried + c * out, up, go[2] * carried + s * out] as V3,
      };
    });
    const bubbles = into ? Array.from({length: BUBBLES}, () => {
      const born = when + 0.75 * random() ** 1.4, start = track(born), spread = size * (0.6 + 1.2 * random()), [c, s] = round();
      return {born, start: [start[0] + c * spread, start[1] + size * (random() - 0.5) * 2, start[2] + s * spread] as V3, go: 0.1 + 0.12 * random(), rise: 0.25 + 0.75 * random(), size: size * (0.02 + 0.11 * random() ** 3), phase: random() * 9};
    }) : [];
    const water = createSolids(stage, {
      geometry: dropShape, count: DROPS, color: [0.12, 0.13, 0.14], roughness: 0.12,
      surface: 'float rim = 1. - abs(dot(n, normalize(cameraPosition - vWorld))); glow = uHorizon*(.16 + .75*rim*rim) + uSunColor*.35*pow(max(dot(normalize(vWorld - cameraPosition), uSun), 0.), 6.);',
    });
    // 气泡中间是透的，只看得见亮边和一点高光
    const air = into && createSolids(stage, {
      geometry: bubbleShape, count: BUBBLES, color: [0.1, 0.12, 0.12], roughness: 0.15,
      surface: 'float rim = 1. - abs(dot(n, normalize(cameraPosition - vWorld))), shine = smoothstep(.86, .95, dot(n, normalize(uSun + normalize(cameraPosition - vWorld)))); if (rim < .5 && shine < .1) discard; glow = vec3(.4, .95, .9)*uSunColor.g*(.12 + .5*rim*rim*max(n.y*.5 + .6, 0.) + shine);',
    });
    // 白沫贴着浪，一圈圈的点每帧落到水面上。一层在水面上，一层在水面下，从哪边看都有
    const lather = new three.BufferGeometry(), spots = new three.Float32BufferAttribute(DOTS * 6, 3), ages = new three.Float32BufferAttribute(DOTS * 4, 2);
    lather.setAttribute('position', spots);
    lather.setAttribute('normal', new three.Float32BufferAttribute(Array.from({length: DOTS * 2}, () => [0, 1, 0]).flat(), 3));
    lather.setAttribute('aFoam', ages);
    lather.setIndex([0, DOTS].flatMap(first => Array.from({length: DOTS - SLICES}, (_, i) => { const [a, b] = [first + i, first + i - (i % SLICES) + ((i + 1) % SLICES)]; return [a, b, a + SLICES, b, b + SLICES, a + SLICES]; }).flat()));
    const foam = createSolids(stage, {
      geometry: lather, count: 1, thin: true, color: [0.27, 0.31, 0.32], roughness: 0.9,
      surface: `float big = texture2D(uNoise, vWorld.xz*${(0.05 / size).toFixed(3)}).g, fine = texture2D(uNoise, vWorld.zx*${(0.27 / size).toFixed(3)} + .4).b, lace = 1. - abs(texture2D(uNoise, vWorld.xz*${(0.13 / size).toFixed(3)} + .2).g - .5)*4.;
        float f = big*.3 + fine*.27 + lace*.22 + texture2D(uNoise, vWorld.xz*${(0.9 / size).toFixed(3)}).b*.21; if (f < mix(.34, .8, min(vFoam.y/2., 1.)) + .4*smoothstep(.4, 1., vFoam.x)) discard; albedo *= .45 + fine;
        if (cameraPosition.y < vWorld.y) glow = vec3(.42, .8, .76)*uSunColor.g*(.1 + .3*fine);   // 从底下看，太阳透过来`,
    });
    const parts = [water, foam, ...(air ? [air] : [])], hidden: V3 = [0, -999, 0];
    return {
      parts,
      update(t: number) {
        const since = t - when, on = since >= 0 && since < LASTS;
        for (const part of parts) part.mesh.visible = on;
        if (!on) return;
        water.mesh.visible = since < 3;
        foam.mesh.visible = since < 2.6;
        if (since < 3) drops.forEach((drop, i) => {
          const age = t - drop.born, y = drop.start[1] + drop.go[1] * age - 4.9 * age * age;
          if (age < 0 || age > 2.4 || y < -0.15) { water.place(i, hidden, [0, 0, 0]); return; }
          const fall = drop.go[1] - 9.8 * age, fast = Math.hypot(drop.go[0], fall, drop.go[2]);
          water.place(i, [drop.start[0] + drop.go[0] * age, y, drop.start[2] + drop.go[2] * age], [drop.size, drop.size, drop.size * (1.2 + fast * 0.35)], [Math.atan2(-fall, drop.go[2]), Math.asin(drop.go[0] / (fast + 1e-6)), 0]);
        });
        if (air) bubbles.forEach((one, i) => {
          const age = t - one.born, slide = one.go * (1 - Math.exp(-age * 3)), y = one.start[1] + go[1] * slide + one.rise * age;
          if (age < 0 || age > 4 || y > -0.05) { air.place(i, hidden, [0, 0, 0]); return; }
          const grown = one.size * (1 + 0.15 * age), sway = one.size * 1.5 * Math.min(1, age * 2);
          air.place(i, [one.start[0] + go[0] * slide + sway * Math.sin(age * 7 + one.phase), y, one.start[2] + go[2] * slide + sway * Math.cos(age * 6 + one.phase * 2)], [grown, grown * 0.8, grown]);
        });
        const wide = size * (2 + 6 * (1 - Math.exp(-since * 2.2))), slide = 0.25 * (1 - Math.exp(-since * 2));
        for (let i = 0; i < DOTS && since < 2.6; i += 1) {
          const r = Math.floor(i / SLICES) / (RIMS - 1), a = ((i % SLICES) / SLICES) * Math.PI * 2;
          const [x, z] = [at[0] + go[0] * slide + Math.cos(a) * r * wide, at[2] + go[2] * slide + Math.sin(a) * r * wide], y = swell.heightAt(x, z, t);
          [0.02, -0.02].forEach((off, side) => { spots.setXYZ(side * DOTS + i, x, y + off, z); ages.setXY(side * DOTS + i, r, since); });
        }
        spots.needsUpdate = true;
        ages.needsUpdate = true;
        for (const part of parts) part.commit();
      },
    };
  });
  return {
    objects: bursts.flatMap(one => one.parts.map(part => part.mesh)),
    update(t: number) { for (const one of bursts) one.update(t); },
    dispose() { for (const one of bursts) for (const part of one.parts) part.dispose(); },
  };
}
