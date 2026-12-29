/**
 * 云、烟、火：一层能从旁边看也能钻过去的云，从一点冒出来被风吹弯的烟，一瞬间亮起来再变黑的火球。
 * 三样是同一团气，光、影子和远近的颜色都跟着这个世界的 lightAt 走。
 *
 *   look: cinema({grade, air, extras: stage => ({volume: createBillow<Path>(stage, (path, t) => ({
 *     wind: [-3, 0, 1],                                                     // 每秒吹多远，云和烟都跟它走
 *     layer: {bottom: -22, top: 0, cover: .8, puff: 11},                    // 云层
 *     plumes: [{from: [0, 60, -250], since: 4, width: 6, rise: 30, tint: [.05, .045, .04]}],   // 烟柱
 *     bursts: [{at: [0, 64, -250], when: 4, size: 26}],                     // 火球
 *   }))})})
 *
 * 换成别的：
 *   白汽、炊烟、烟囱   plumes 的 tint 调到 [.9, .9, .9]，width 收到几十厘米，rise 是第一秒升多高
 *   着火的东西         plumes 加 fire，写火苗有多高
 *   烟停了             plumes 加 until，下半截先断，上面那截自己飘走
 *   炸完一直冒烟       同一个地方放一个 burst、一个 plume，since 和 when 写成同一刻
 *   一头扎进云里       让机位穿过 layer。主角会被云吞掉，用 hole 在它周围留一块空
 *   冲击波、大东西掠过  layer 的 ring：一圈云被拱起来，圈里塌下去
 *   落地喷开的灰、脚边的淡烟  用 dust.ts，几十粒就够，一幕里想落几次落几次
 *   大东西落地，尘土贴着地推开  layer 写 cover: 0、薄薄一层，加 tint 和 dense，ring 的 radius 越走越慢，height 慢慢落到 0，见 samples/transitions/relay.ts
 *   几公里的天         按米写：{bottom: 700, top: 1500, cover: .55, puff: 200, patchy: 1}，站在海上抬头看、飞到云上往下看都行，配 sea.ts
 *   云挡住了要看的东西   先换 shift 挪整片云，还不行再用 hole
 *
 * 云厚不厚、有没有亮面，先看光：主光放在侧面或者侧后方，高度角 10 到 35 度，亮面、暗面和透光的边才分得开；正顶光、正顺光都会平。
 * 云里没有东西就看不出远近，放一个大小熟悉的东西进去，或者让云缝露出底下。
 *
 * 不合适：屋里薄薄一层光柱（用 Grade 的 rays）、贴地的雾（lightAt 的 fog）、只当远景看的天（Air 的 veil），这三样便宜得多。
 * 平面画风也不合适。它在三分之一分辨率里算，边缘天生是软的，要一根一根看清的火苗得另做。
 *
 * 多花多少：1080p 一层云、两股烟、一个火球，几年前的游戏显卡每帧多 1 到 2 毫秒，没有显卡每帧多 0.1 到 0.2 秒。打开时多等一到两秒。
 */
import {createCloudNoise} from '../samples/water/cloud';
import type {Path, Stage, V3, Volume} from './types';

export type Layer = {
  bottom: number; top: number;
  /** 云长得不合意时，把整片云挪开多远（x、z），挑一块喜欢的放在镜头前 */
  shift?: [number, number];
  /** 盖住多少，0 到 1。0.5 是一朵一朵，0.8 是云海带几道缝 */
  cover: number;
  /** 一团鼓包多大。云层厚度是它的两三倍最像 */
  puff: number;
  /** 一片密一片疏，0 到 1。铺开几十公里从高处看的云写 1，不然看得出花纹在重复。不写处处一样匀 */
  patchy?: number;
  /** 染成什么颜色，不写是白云。沙尘 [.6, .38, .24] */
  tint?: V3;
  /** 多浓，不写是 1。扬起来的尘土 0.3 到 0.5 */
  dense?: number;
  hole?: {at: V3; radius: number};
  ring?: {at: V3; radius: number; height: number};
};
export type Plume = {from: V3; since: number; until?: number; /** 出口多宽 */ width: number; /** 第一秒升多高，往后越升越慢。不写是出口的 3.2 倍 */ rise?: number; /** 烟自己的颜色，黑烟 0.05，白汽 0.9 */ tint: V3; /** 出口的火有多高 */ fire?: number; /** 每升一个单位往外张多少，不写是 0.55 */ spread?: number; /** 几秒散完，不写就一直浓着 */ fade?: number; /** 多浓，不写是 1，浓烟。茶汽、哈气 0.1 到 0.2，看得见后面的东西 */ dense?: number};
export type Burst = {at: V3; when: number; /** 最大时的半径 */ size: number; /** 从亮到黑几秒，越大的火球越久，不写是 1.5 */ burn?: number};
export type Billow = {wind: V3; layer?: Layer; plumes?: Plume[]; bursts?: Burst[]};

/** 云层在哪里有、堆多高。海面上的云影也用它，所以影子一定在云的正下方 */
export const LAYER_GLSL = /* glsl */ `
precision highp sampler3D;
uniform sampler3D uPuff; uniform vec3 uWind; uniform vec4 uLayer; uniform vec2 uShift; uniform float uCover;
vec2 overAt(vec2 p){ return (p - uShift - uWind.xz*uTime)/uLayer.z; }
/** 花纹隔一段会重复，让远处换一层切面，就看不出来了 */
float shuffle(vec2 w){ return uLayer.w*(sin(w.x*.043 + 1.7*sin(w.y*.029)) + sin(w.y*.037 - w.x*.017)); }
/** 0 以下没有云，1 堆到最高 */
float liftAt(vec2 w){
  float heap = texture(uPuff, vec3(w*.071, .31 + shuffle(w)*.4)).r*.62 + texture(uPuff, vec3(w.y*.031 - w.x*.013, .77, w.x*.031 + w.y*.013)).r*.38;
  if (uLayer.w > 0.) heap += uLayer.w*.8*(texture(uPuff, vec3(w.x*.0061 + w.y*.0023, .13, w.y*.0061 - w.x*.0023)).r - .5);
  return clamp((heap - mix(.78, .2, uCover))/.3, -1., 1.);
}
`;
export function layerUniforms({three, seed}: Pick<Stage, 'three' | 'seed'>) {
  const uniforms = {
    uPuff: {value: createCloudNoise(three, seed)}, uWind: {value: new three.Vector3()},
    uLayer: {value: new three.Vector4()}, uShift: {value: new three.Vector2()}, uCover: {value: 0},
  };
  return {
    uniforms,
    set({wind, layer}: Pick<Billow, 'wind' | 'layer'>) {
      uniforms.uWind.value.set(...wind);
      uniforms.uLayer.value.set(layer?.bottom ?? 0, layer?.top ?? 0, layer?.puff ?? 0, layer?.patchy ?? 0);
      uniforms.uShift.value.set(...(layer?.shift ?? [0, 0] as [number, number]));
      uniforms.uCover.value = layer?.cover ?? 0;
    },
  };
}

const GLSL = /* glsl */ `
${LAYER_GLSL}
#define STEPS 120
uniform vec4 uStain; uniform vec4 uHole; uniform vec4 uRing; uniform float uRingHeight;
uniform vec4 uFrom[PLUMES]; uniform vec4 uGo[PLUMES]; uniform vec4 uTint[PLUMES]; uniform float uFire[PLUMES]; uniform float uDense[PLUMES];
uniform vec4 uBall[BURSTS]; uniform vec4 uHeat[BURSTS];

/** 烧到多热是什么颜色：1 是刺眼的黄白，0.6 橙，0.3 暗红，0 不亮 */
vec3 burning(float h){ h = max(h, 0.); return vec3(9., 2.2*h, .45*h*h*h)*h*h; }
float puffs(vec3 q){ return texture(uPuff, q).r; }
/** 大包上再长小包。个头大的烟只用一层会糊 */
float lumps(vec3 q){ return puffs(q)*.72 + puffs(q*2.7 + .3)*.28; }
/** 鼓包上亮、沟里暗，黑烟全靠它才看得出一团一团 */
float crease(float bump){ return .3 + 1.5*smoothstep(.3, .75, bump); }
/** 边上再啃碎一点，里面不动 */
float bitten(float d, vec3 q){ return d - ((1. - texture(uPuff, q).g)*.42 + (1. - texture(uPuff, q*2.7).g)*.16)*(1. - smoothstep(0., .8, d)); }

/** 云层：先看这一片堆多高，再加上一团一团的鼓包。返回陷进云里几团深，room 是离云还有几团远 */
float layerAt(vec3 p, bool fine, out float room, out float bump){
  float size = uLayer.z; vec2 w = overAt(p.xz);
  float whole = uLayer.y - uLayer.x, lift = liftAt(w), far = (length(p.xz - uRing.xz) - uRing.w)/size;
  float top = whole*lift + uRingHeight*cos(far*1.15 + .5)*exp(-far*far*.09) - .3*min(uRingHeight, whole)*smoothstep(1., 5., -far);   // 浪再高，圈里也只塌掉三成，不然云会碎光
  float high = p.y - uLayer.x, f = min((top - high)/size, high/size*2.);
  if (uHole.w > 0.) f = min(f, (length(p - uHole.xyz) - uHole.w)/size*2.);
  room = -f - 1.; bump = 0.;
  if (room > 0.) return -1.;
  vec3 q = vec3(w.x, p.y/size - uTime*.02 + shuffle(w)*3., w.y)*.36;
  bump = puffs(q);
  float d = f + (bump - .56)*2.3*mix(.3, 1., smoothstep(-.9, 0., f));   // 离云身远的地方收住，天上才不会飘碎渣
  if (uLayer.w > 0.) d -= .7*smoothstep(.14, -.04, lift);               // 大晴天里不留米粒大的碎云
  return fine && d > 0. ? bitten(d, q*3.1) : d;
}

/** 烟柱：越升越慢，所以高处的烟更老、被风带得更远。鼓包跟着烟一起往上走、一起长大 */
float plumeAt(vec3 p, int i, bool fine, out float room, out float girth, out float age, out float bump){
  vec3 d = p - uFrom[i].xyz; float w = uFrom[i].w, rise = uGo[i].x, h = max(d.y, 0.);
  age = pow(h/rise, 1.5); float born = uTime - age, r = w + uGo[i].w*h;
  float speed = rise/(1.5*sqrt(h/rise) + .15), lead = (born - uGo[i].y)*speed/r;
  r *= 1. + .6*smoothstep(0., 1., 1.7 - lead*.6);   // 刚冲上去的头往外翻，比身子胖一圈
  vec2 lean = uWind.xz*1.5*sqrt(h/rise)/rise;
  vec3 o = vec3(d.x - uWind.x*age - r*.3*sin(born*1.9), 0., d.z - uWind.z*age - r*.3*sin(born*1.3 + 2.)), along = normalize(vec3(lean.x, 1., lean.y));
  float beside = length(o - along*dot(o, along))/r;
  float head = max(1. - lead/1.4, 0.), tail = max(1. - (uGo[i].z - born)*speed/r, 0.);
  float f = 1. - length(vec3(beside, head, tail)); f = min(f, d.y/w*2. + .6) - age*uTint[i].w*.5;
  girth = r; bump = 0.; room = -f - .9;
  if (room > 0.) return -1.;
  // 鼓包按大小分档，两档之间渐变：烟越往上张得越开，包也越大，不会被拉长
  float step_ = log2(r/w), k = floor(step_); vec3 q;
  for (int j = 0; j < 2; j++) {
    float size = w*exp2(k + float(j)), at = max((size - w)/uGo[i].w, w*.3);
    q = (d - vec3(uWind.x, rise/(1.5*sqrt(at/rise) + .15), uWind.z)*uTime)/(size*1.6) + float(i)*.37;
    bump += lumps(q)*(j == 0 ? 1. - smoothstep(.2, .8, step_ - k) : smoothstep(.2, .8, step_ - k));
  }
  float e = f + (bump - .42)*1.9*mix(.2, 1., smoothstep(-.7, .1, f));
  return fine && e > 0. ? bitten(e, q*2.9) : e;
}

/** 火球：一边胀大一边往上翻，花纹跟着它一起胀 */
float burstAt(vec3 p, int i, bool fine, out float room, out float bump){
  vec3 d = (p - uBall[i].xyz)/uBall[i].w; float out_ = length(d.xz);
  vec2 m = vec2(out_ - .5, d.y); float turn = uHeat[i].y*exp(-dot(m, m)*2.2), c = cos(turn), s = sin(turn);
  m = vec2(c*m.x - s*m.y, s*m.x + c*m.y);
  float f = 1. - length(d*vec3(1., 1.12, 1.)); room = -f - .75; bump = 1.;
  if (room > 0.) return -1.;
  vec3 q = vec3(d.xz/max(out_, 1e-3)*(m.x + .5), m.y).xzy*.8 + float(i)*.41;
  bump = lumps(q);
  float e = f + (bump - .47)*1.4 - (1. - uHeat[i].z)*.6;
  return fine && e > 0. ? bitten(e, q*2.9) : e;
}

/** 返回 rgb = 颜色，a = 背后还透过来多少 */
vec4 marchVolume(vec3 eye, vec3 ray, float stop, float jitter){
  float toSun = dot(ray, uSun), t = .3 + jitter*.3, pass = 1., deep = 0.;
  // 逆着光看，云边会亮起来
  float phase = .62 + .5/pow(1.3 - 1.02*toSun, 1.5)*.42;
  vec3 light = vec3(0.), top = uZenith*1.5 + uHorizon*.35, low = uHorizon*.22 + uZenith*.42;
  float reach = max(2400., uLayer.z*200.);                 // 云越大，看得越远
  if (stop >= uClip.y*.98) stop = reach;                   // 背后只有天和海，不受镜头的 far 限制
  for (int n = 0; n < STEPS; n++) {
    if (t >= stop || pass < .02 || t > reach) break;
    vec3 p = eye + ray*t, sum = vec3(0.); float thick = 0., next = 1e5, room, girth, age, bump;
    vec3 flash = vec3(0.);
    for (int i = 0; i < BURSTS; i++) if (uHeat[i].x > 0.) { vec3 o = p - uBall[i].xyz; float s = uBall[i].w*uBall[i].w; flash += burning(uHeat[i].x)*.5*s/(dot(o, o) + s); }
    if (uLayer.z > 0.) {
      float size = uLayer.z, d = layerAt(p, true, room, bump);
      next = min(next, room > 0. ? max(room*size*.7, size*.12) : size*clamp(abs(d)*.3, .025, .1) + t*.009);   // 越贴近云面步子越小，不然近处的云会出木纹
      if (d > 0.) {
        float r2, b2, a = max(layerAt(p + uSun*size*.35, true, r2, b2), 0.)*.5 + max(layerAt(p + uSun*size*1.1, false, r2, b2), 0.)*.9 + max(layerAt(p + uSun*size*2.6, false, r2, b2), 0.)*1.4;
        float high = clamp((p.y - uLayer.x)/(uLayer.y - uLayer.x), 0., 1.1), k = smoothstep(0., .5, d)*7.*uStain.w/size*(1. - smoothstep(reach*.6, reach*.95, t));
        vec3 lit = uSunColor*(exp(-a*2.1)*.8 + exp(-a*.5)*.2)*phase*.3 + mix(low*.55, top, high*high)*(.5 + .5*exp(-d*1.4))*(.6 + .4*crease(bump)) + flash*.8; lit *= uStain.rgb;
        sum += lit*k; thick += k;
      }
    }
    for (int i = 0; i < PLUMES; i++) {
      if (uFrom[i].w <= 0.) continue;
      float d = plumeAt(p, i, true, room, girth, age, bump);
      next = min(next, room > 0. ? max(room*girth*.6, girth*.12) : girth*.08 + t*.004);
      if (d > 0.) {
        float r2, g2, a2, b2, a = max(plumeAt(p + uSun*girth*.15, i, true, r2, g2, a2, b2), 0.)*1.3 + max(plumeAt(p + uSun*girth*.7, i, false, r2, g2, a2, b2), 0.)*1.5;
        a *= mix(.25, 1., uDense[i]);   // 淡的汽自己挡不住光，里外一样白
        float k = smoothstep(0., .22, d)*13.*uDense[i]/girth*clamp(1.2 - age*uTint[i].w, 0., 1.);
        vec3 lit = uTint[i].rgb*(uSunColor*(exp(-a*2.4)*.85 + exp(-a*.6)*.15)*phase*.55 + mix(low, top, .3)*(.35 + .65*exp(-d*2.)) + flash)*crease(bump);
        if (uFire[i] > 0.) lit += burning(1.35 - (p.y - uFrom[i].y)/uFire[i] - bump*.8);
        sum += lit*k; thick += k;
      }
    }
    for (int i = 0; i < BURSTS; i++) {
      if (uBall[i].w <= 0.) continue;
      float b2, r2, size = uBall[i].w, d = burstAt(p, i, true, room, bump);
      next = min(next, room > 0. ? max(room*size*.6, size*.08) : size*.075);
      if (d > 0.) {
        float a = max(burstAt(p + uSun*size*.13, i, true, r2, b2), 0.)*1.3 + max(burstAt(p + uSun*size*.8, i, false, r2, b2), 0.)*1.6;
        float k = smoothstep(0., .3, d)*11./size*uHeat[i].z, hot = uHeat[i].x*1.5 - bump*uHeat[i].w + d*.25;   // 外面先凉，缝里还红着
        sum += (vec3(.075, .067, .06)*(uSunColor*(exp(-a*2.4)*.9 + exp(-a*.6)*.1)*phase*.4 + mix(low, top, .6))*crease(bump) + burning(min(hot, 1.4)))*k; thick += k;
      }
    }
    if (thick > 0.) {
      float keep = exp(-thick*next), gone = pass*(1. - keep);
      light += gone*sum/thick; deep += gone*t; pass *= keep;
    }
    t += next;
  }
  if (pass > .995) return vec4(0., 0., 0., 1.);
  pass = max(pass - .02, 0.)/.98;
  // 越远越化进天边的颜色，和场景里别的东西用同一套空气
  vec3 seen = light/(1. - pass);
  return vec4(throughAir(seen, eye, eye + ray*deep/(1. - pass))*(1. - pass), pass);
}`;

/** most 是同一刻最多几股烟、几个火球，写大了每帧都要多算 */
export function createBillow<P extends Path>({three, seed}: Pick<Stage, 'three' | 'seed'>, at: (path: P, t: number) => Billow, most = {plumes: 1, bursts: 1}): Volume<P> {
  const layers = layerUniforms({three, seed});
  const list = (n: number) => ({value: Array.from({length: n}, () => new three.Vector4())});
  const uniforms = {
    ...layers.uniforms, uStain: {value: new three.Vector4()}, uHole: {value: new three.Vector4()}, uRing: {value: new three.Vector4()}, uRingHeight: {value: 0},
    uFrom: list(most.plumes), uGo: list(most.plumes), uTint: list(most.plumes), uFire: {value: Array.from({length: most.plumes}, () => 0)}, uDense: {value: Array.from({length: most.plumes}, () => 1)},
    uBall: list(most.bursts), uHeat: list(most.bursts),
  };
  return {
    glsl: GLSL.replace(/PLUMES/g, String(most.plumes)).replace(/BURSTS/g, String(most.bursts)),
    uniforms,
    update(path, t) {
      const now = at(path, t), {wind, layer, plumes = [], bursts = []} = now;
      layers.set(now);
      uniforms.uStain.value.set(...(layer?.tint ?? [1, 1, 1] as V3), layer?.dense ?? 1);
      uniforms.uHole.value.set(...(layer?.hole?.at ?? [0, 0, 0] as V3), layer?.hole?.radius ?? 0);
      uniforms.uRing.value.set(...(layer?.ring?.at ?? [0, 0, 0] as V3), layer?.ring?.radius ?? 0);
      uniforms.uRingHeight.value = layer?.ring?.height ?? 0;
      uniforms.uFrom.value.forEach((one, i) => {
        const plume = plumes[i];
        const on = plume !== undefined && t > plume.since;
        one.set(...(plume?.from ?? [0, 0, 0] as V3), on ? plume.width : 0);
        if (!on) return;
        uniforms.uGo.value[i]!.set(plume.rise ?? plume.width * 3.2, plume.since, plume.until ?? 1e4, plume.spread ?? 0.55);
        uniforms.uTint.value[i]!.set(...plume.tint, plume.fade ? 1 / plume.fade : 0);
        uniforms.uFire.value[i] = plume.fire ?? 0;
        uniforms.uDense.value[i] = plume.dense ?? 1;
      });
      uniforms.uBall.value.forEach((one, i) => {
        const burst = bursts[i];
        const age = burst ? t - burst.when : -1;
        if (!burst || age <= 0) { one.set(0, 0, 0, 0); uniforms.uHeat.value[i]!.set(0, 0, 0, 0); return; }
        // 先猛地胀开，再慢慢胀；热气往上走，风再把它带偏
        const size = burst.size * (0.85 * (1 - Math.exp(-age * 8)) + 0.4 * (1 - Math.exp(-age * 0.8)));
        one.set(burst.at[0] + wind[0] * age, burst.at[1] + size * 0.6 + burst.size * 0.3 * age, burst.at[2] + wind[2] * age, size);
        const u = age / (burst.burn ?? 1.5);
        uniforms.uHeat.value[i]!.set(0.95 * Math.exp(-u * 0.9) + 0.6 * Math.exp(-u * 12), 1.9 * (1 - Math.exp(-u * 0.9)), Math.exp(-Math.max(0, u - 1.4) * 0.8), 0.3 + 1.1 * (1 - Math.exp(-u * 2)));
      });
      return true;
    },
    dispose: () => uniforms.uPuff.value.dispose(),
  };
}
