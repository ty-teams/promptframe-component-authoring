/**
 * 三维画面默认的成像：场景画完之后，加上接触处的暗、运动模糊、泛光、光束、调色，也能放体积云和透镜。
 * 浓淡全由 grade 决定：从下面的 studio 起步是克制的棚拍，照光来挑用 grades；samples/water 是浓的一头。
 * 想要完全不同的样子，照这个文件的接口自己写一个，例如 samples/cannae/look.ts。
 *
 * 平台把场景的线性颜色和深度交给这里（manifest 里 spatialEntry.lookPass 声明），顺序是：
 *   1. 接触处的暗：物体挨着的缝隙、墙脚压暗，带着两边东西自己的颜色，实体才不像浮着（grade.contact）
 *   2. 体积：云、烟在低分辨率里算，再叠到场景上（extras 里的 volume，可以没有）；接着是尘土（dust.ts），后面虚掉、糊掉时带上它
 *   3. 透镜和运动模糊：透镜要折射它背后的真实画面，所以排在云后面（extras 里的 lens，可以没有）
 *   4. 光点：叠在云的前面，不糊也不虚
 *   5. 泛光和光束
 *   6. 调色：一大片都过亮的先收一收（grade.hold），转成显示颜色，再压暗角、加颗粒
 *   7. 版面上的字，见 page.ts
 */
import type * as THREE from 'three';
import type {CreateHdrPass} from '@promptframe/component-kit/spatial-program';
import type {ComponentProps} from '../schema';
import {AIR_GLSL, createAir, createNoiseTexture, createSlopeTexture} from './air';
import {pathFor} from './timeline';
import {mix, mix3, type V3} from './maths';
import {DUST_LAYER} from './dust';
import {layPages} from './page';
import type {Area} from './road';
import type {AirSettings, Grade, Lens, Light, Look, Path, Stage, Volume, World} from './types';

/** 光点所在的图层。主画面不画它，倒影和本文件会画。 */
export const FRONT_LAYER = 1;
export const FRONT_NAME = 'front';
/** 克制的底子：高光收得住，东西落得稳，颜色几乎不偏。用法 cinema({grade: {...studio, exposure: 1.2}, air}) */
export const studio: Grade = {exposure: 1, bloom: 0.07, vignette: 0.08, grain: 0.016, saturation: 1, shutter: 0.4, contact: 0.8, rays: 0, tone: 0.3};

/**
 * 几套调好的起步值，看这一幕是什么光来挑：grade: grades.day。要改一两项写 {...grades.day, exposure: 0.8}，一幕里光变了用 mixGrade。
 *   day    太阳照着的实物：桌面、屋子、街道、纸和木头。晒着的白是奶油色，影子里还看得清颜色
 *   open   开阔的天地：田野、山、海湾、沙漠
 *   sea    压着云的海、雾、雨前。整幅暗，水发青，亮的只有天边和浪尖
 *   night  夜里自己发光的东西：灯、火、窗户、屏幕、星星。灯边上有光晕，黑的地方是干净的黑
 *   room   屋里，一扇窗透进来的光。影子浅，发暖
 *   paper  平着打光的纸和印刷品：日历、图表、信纸占满画面。白就是白，黑字是黑的，不泛光
 * 挑完不够好，先看光，别急着加 contrast：这条曲线自己带反差，表里都在 1 上下，加到 1.15 影子里的东西就没了。
 * 晴天，晒着的地方比影子里亮五到十倍；到了二三十倍，影子就是一块黑，把 shade 写亮一点。
 * 影子的颜色也由 shade 定：户外影子里照进来的是蓝天，写 [.34, .48, .8]；屋里照进来的是四面墙，写 [.5, .5, .56]，写蓝了影子会发紫。
 * exposure 照 sunColor 3 上下定的，光给得小就往上加。
 */
export const grades = {
  day: {...studio, exposure: 0.62, contrast: 0.92, saturation: 1.11, highlights: [1.08, 1, 0.93], shadows: [1.28, 1.15, 1.05], tone: 0, bloom: 0.22, bloomFrom: 4.5, vignette: 0.16, crevice: [0.2, 0.15, 0.13]},
  open: {...studio, exposure: 1.12, contrast: 1.04, saturation: 1.16, tone: 0.1, bloom: 0.2, bloomFrom: 1.8, vignette: 0.16, contact: 0.6},
  sea: {...studio, exposure: 1.16, contrast: 0.9, saturation: 1.12, highlights: [1.04, 1, 0.97], shadows: [1.2, 1.22, 1.2], tone: 0.5, bloom: 0.3, bloomFrom: 1.8, vignette: 0.34, grain: 0.021, contact: 0.6},
  night: {...studio, exposure: 1.12, contrast: 1.06, saturation: 1.08, shadows: [1.09, 1, 0.96], tone: 0, bloom: 0.7, bloomFrom: 0.8, vignette: 0.34, grain: 0.02},
  paper: {...studio, curve: 'plain', contrast: 1.06, saturation: 1.05, tone: 0, bloom: 0, vignette: 0.1, grain: 0.02, contact: 0, shutter: 0.3},
  room: {...studio, exposure: 1.04, contrast: 0.76, saturation: 1.04, highlights: [1.03, 1, 0.97], shadows: [1.12, 1.05, 0.96], tone: 0, bloom: 0.5, bloomFrom: 1.6, vignette: 0.4, grain: 0.025},
} satisfies Record<string, Grade>;

/** 两种调色之间取一个，让调色跟着剧情走：grade: t => mixGrade(night, day, ease(4, 6, t)) */
export function mixGrade(a: Grade, b: Grade, u: number): Grade {
  const out = {...a, ...b};
  for (const key of Object.keys(out) as (keyof Grade)[]) {
    const one = a[key] ?? NEUTRAL[key] ?? b[key];
    const two = b[key] ?? NEUTRAL[key] ?? a[key];
    Object.assign(out, {[key]: typeof one === 'string' ? (u < 0.5 ? one : two) : Array.isArray(one) ? mix3(one, two as V3, u) : mix(one as number, two as number, u)});
  }
  return out;
}
const NEUTRAL: Partial<Grade> = {hold: 0.5, tone: 1, contrast: 1, curve: 'soft', shadows: [1, 1, 1], highlights: [1, 1, 1]};

/** 片子没写 lightAt 时用的光：侧上方一盏白灯，四周是中性灰 */
export const PLAIN_LIGHT: Light = {sun: [0.4, 0.8, 0.45], sunColor: [1, 1, 1], zenith: [0.3, 0.32, 0.35], horizon: [0.5, 0.5, 0.5], glow: [0, 0, 0], fog: 0};

/** 体积在成片宽度的几分之一里算 */
const VOLUME_SCALE = 1 / 3;

const VERTEX = /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`;
/** 由屏幕位置得到视线方向和场景距离 */
const VIEW_GLSL = /* glsl */ `
uniform sampler2D uDepth; uniform vec3 uEye; uniform vec3 uForward; uniform vec3 uViewAhead; uniform vec3 uViewAcross; uniform vec3 uViewAbove; uniform vec2 uClip;
varying vec2 vUv;
// 视线直接用镜头的三根轴拼。用逆矩阵反推是大数减大数，站到几千米高时视线会一格一格地跳
vec3 rayAt(vec2 uv){ return normalize(uViewAhead + uViewAcross*(uv.x*2. - 1.) + uViewAbove*(uv.y*2. - 1.)); }
float distanceAt(vec2 uv, vec3 ray){
  float z = texture2D(uDepth, uv).x;
  float away = uClip.x*uClip.y/mix(uClip.y, uClip.x, z);
  return away/max(dot(ray, uForward), .05);
}
float hash_(vec2 p){ return fract(52.9829189*fract(dot(p, vec2(.06711056, .00583715)))); }
`;

/** solids 在透明通道里写了自己有几成是太阳直接照到的，1.002 到 1.902。光束、光晕是叠加上去的，会把这个数也加大一截：超出来的就当没写，不然整面墙会被当成照不到太阳的地方压黑 */
const SUNNY_GLSL = 'float sunnyOf(float a){ return a > 1.95 ? 0. : clamp((a - 1.002)/.9, 0., 1.); }';

/** 往这张画布上画时，只画这一块 */
export function cropTo(target: THREE.WebGLRenderTarget, area?: Area) {
  target.scissorTest = Boolean(area);
  if (area) target.scissor.set(Math.floor(area.x * target.width), Math.floor(area.y * target.height), Math.ceil(area.w * target.width) + 1, Math.ceil(area.h * target.height) + 1);
}

/** 对焦：焦点有多远，虚化有多强（1 约等于微距，0 是全清楚） */
export type Focus<P extends Path> = (path: P, t: number) => {distance: number; blur: number};
/** 镜头跟着谁跑：它在哪、多大一团。运动模糊默认只算镜头的移动，跟着镜头一起跑的主角会被当成背景糊出重影；
 *  写了它，这一团按自己的位移算，主角清楚，背景照糊。 */
export type Follow<P extends Path> = (path: P, t: number) => {at: V3; radius: number};

export const cinema = <P extends Path>(settings: {
  /** 整片一种，或者写成时间的函数 */
  grade: Grade | ((t: number, path: P) => Grade);
  /** 不写就用片子 world 里的 air；两边都没写，就是干净的空气 */
  air?: AirSettings;
  extras?(stage: Stage): {volume?: Volume<P>; lens?: Lens<P>; focus?: Focus<P>; follow?: Follow<P>};
}): Look<P> => Object.assign((world: World<P>) => (({three, root}, initial) => {
  const gradeAt = typeof settings.grade === 'function' ? settings.grade : () => settings.grade as Grade;
  /** 用到了随时间变、亮处泛光、反差或偏色。没用到时着色器一个字都不变，旧片子的画面才会一模一样 */
  const rich = typeof settings.grade === 'function' || (['bloomFrom', 'contrast', 'shadows', 'highlights'] as const).some(key => key in settings.grade);
  const taps = rich ? 16 : 8; // 运动模糊沿路取几个点
  const air = createAir(three, settings.air ?? world.air);
  /** 有灯的片子：接触暗那一遍顺手收一下亮东西映过来的颜色。没写灯时着色器一个字都不变 */
  const lamps = Boolean(pathFor(world, initial.beats).lampsAt);
  const noise = createNoiseTexture(three, initial.seed);
  const slope = createSlopeTexture(three, noise);
  const extras: {volume?: Volume<P>; lens?: Lens<P>; focus?: Focus<P>; follow?: Follow<P>} = settings.extras?.({three, seed: initial.seed, words: {...world.story.words, ...initial.words}, air, noise, slope, pictures: {}, clips: {}, models: {}}) ?? {};
  const scene = new three.Scene();
  const flat = new three.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new three.Mesh(new three.PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  scene.add(quad);
  const before = new three.PerspectiveCamera(); // 上一瞬间的镜头，用来算运动模糊

  const view = {
    uDepth: {value: null as THREE.Texture | null},
    uEye: {value: new three.Vector3()}, uForward: {value: new three.Vector3()},
    uViewAhead: {value: new three.Vector3()}, uViewAcross: {value: new three.Vector3()}, uViewAbove: {value: new three.Vector3()}, uClip: {value: new three.Vector2()},
  };
  const materials: THREE.ShaderMaterial[] = [];
  const stage = (uniforms: Record<string, {value: unknown}>, fragmentShader: string) => {
    const material = new three.ShaderMaterial({
      uniforms, vertexShader: VERTEX, fragmentShader, depthTest: false, depthWrite: false, toneMapped: false,
    });
    materials.push(material);
    return material;
  };

  const contactPass = stage({...view, uScene: {value: null}, uTexel: {value: new three.Vector2()}, uLens: {value: new three.Vector2()}}, /* glsl */ `
    ${VIEW_GLSL}
    uniform sampler2D uScene; uniform vec2 uTexel; uniform vec2 uLens;
    float away(vec2 uv){ float z = texture2D(uDepth, uv).x; return uClip.x*uClip.y/mix(uClip.y, uClip.x, z); }
    vec3 at(vec2 uv){ uv = (floor(uv/uTexel) + .5)*uTexel; return vec3((uv*2. - 1.)*uLens, 1.)*away(uv); }   // 位置和深度取自同一个像素
    void main(){
      vec2 here = vUv + uTexel*.25;                        // 这里只有一半分辨率，取样点正好压在像素交界上，挪开一点
      vec3 p = at(here);
      vec3 dx = at(here + vec2(uTexel.x, 0.)) - p, ex = p - at(here - vec2(uTexel.x, 0.));
      vec3 dy = at(here + vec2(0., uTexel.y)) - p, ey = p - at(here - vec2(0., uTexel.y));
      vec3 n = normalize(cross(abs(dx.z) < abs(ex.z) ? dx : ex, abs(dy.z) < abs(ey.z) ? dy : ey));
      if (dot(n, p) > 0.) n = -n;                          // 朝不朝镜头要看和视线的夹角。看前后分量的话，平视的海面、地面会一块块翻过去
      float reach = p.z*.075;                              // 看得越远，影响的范围越大，屏幕上的宽度不变
      vec2 cell = mod(floor(gl_FragCoord.xy), 3.);         // 每 3x3 格转满一圈，后面按 3x3 平均才不留条纹
      float turn = (cell.x + cell.y*3.)/9.*6.2832, start = .15 + .85*fract((cell.x*3. + cell.y)*.4444), open = 0.;
      vec3 near = vec3(0.), v = -normalize(p);             // 挡在旁边的东西是什么颜色
      // 沿两个方向各往两边看：旁边的东西把天挡到多高，剩下的那一截天就是这里接得到的光。近处看得密，缝里才暗得下去
      for (int s = 0; s < 2; s++) {
        float a = (float(s) + turn/6.2832)*1.5708;
        vec3 side = vec3(cos(a), sin(a), 0.), level = side - dot(side, v)*v, axis = normalize(cross(level, v)), m = n - axis*dot(n, axis);
        float size = length(m), up = clamp(dot(m, v)/max(size, 1e-5), -1., 1.), lean = sign(dot(level, m))*acos(up);
        vec2 low = vec2(cos(lean + 1.5708), cos(lean - 1.5708)), high = low;
        for (int i = 0; i < 6; i++) {
          float r = (float(i) + start)/6.;
          for (int k = 0; k < 2; k++) {
            vec2 uv = here + side.xy*(k == 0 ? 1. : -1.)*(r*r*.07 + .0008)/uLens;
            vec3 q = at(uv) - p;
            float far = length(q), keep = 1. - smoothstep(reach*.4, reach*1.8, far), rise = dot(q/max(far, 1e-5), v);
            high[k] = max(high[k], mix(low[k], rise, keep));
            if (i == 3) near += min(max(texture2D(uScene, uv).rgb, vec3(0.)), vec3(3.))*max(dot(q/max(far, 1e-5), n) - .08, 0.)*keep;   // 颜色只取四个点，够了
          }
        }
        vec2 h = vec2(acos(high.x), -acos(high.y));
        open += size*.25*(2.*up + 2.*(h.x + h.y)*sin(lean) - cos(2.*h.x - lean) - cos(2.*h.y - lean))*.5;
      }
      near *= 2.6/4.;${lamps ? `
      near = vec3(0.);                                     // 有灯时改收映过来的光：取得更远，只要在这块面的上方
      for (int i = 0; i < 16; i++) {
        float r = sqrt((float(i) + .5)/16.);
        float a = turn*1.7 + float(i)*2.39996;
        vec2 uv = here + vec2(cos(a), sin(a))*r*.2/uLens;
        if (uv.x < 0. || uv.y < 0. || uv.x > 1. || uv.y > 1.) continue;
        vec3 q = at(uv) - p;
        float far = length(q);
        float w = max(dot(q/max(far, 1e-5), n), 0.)*(1. - smoothstep(reach*1.5, reach*5., far));
        near += min(max(texture2D(uScene, uv).rgb, vec3(0.)), vec3(6.))*w;
      }
      near *= 6./16.;` : ''}
      gl_FragColor = vec4(sqrt(near/(1. + near)), clamp(open, 0., 1.));   // 压进 0 到 1，画布用 8 位的就行
    }`);

  const volumePass = extras.volume ? stage({...air.uniforms, ...view, ...extras.volume.uniforms}, /* glsl */ `
    ${AIR_GLSL}
    ${VIEW_GLSL}
    ${extras.volume.glsl}
    void main(){
      vec3 ray = rayAt(vUv);
      gl_FragColor = marchVolume(uEye, ray, distanceAt(vUv, ray), hash_(gl_FragCoord.xy));
    }`) : undefined;

  const glass = extras.volume?.glass, at = glass ? 'at' : 'vUv';   // 镜头上没沾东西时，着色器一个字都不变
  const mergePass = stage({
    ...air.uniforms, ...(glass ? extras.volume!.uniforms : {}), ...view, uScene: {value: null}, uCloud: {value: null}, uContact: {value: null}, uTexel: {value: new three.Vector2()},
    uContactTexel: {value: new three.Vector2()}, uUse: {value: new three.Vector2()}, uCrevice: {value: new three.Vector3(-1)}, uLens: {value: new three.Vector2()}, uSunHere: {value: new three.Vector3()},
  }, /* glsl */ `${AIR_GLSL}${SUNNY_GLSL}
    ${VIEW_GLSL}${glass ?? ''}
    uniform sampler2D uScene; uniform sampler2D uCloud; uniform sampler2D uContact; uniform vec2 uTexel; uniform vec2 uContactTexel; uniform vec2 uUse; uniform vec3 uCrevice;
    float away(vec2 uv){ float z = texture2D(uDepth, uv).x; return uClip.x*uClip.y/mix(uClip.y, uClip.x, z); }
    uniform vec2 uLens; uniform vec3 uSunHere;   // 太阳在镜头里的方向：往右、往上、往前
    vec3 spot(vec2 uv){ return vec3((uv*2. - 1.)*uLens, 1.)*away(uv); }
    /** 只有几个像素宽的缝：x 是这里露着几成；y 是太阳照得到几成——影子图一格好几毫米到好几厘米，贴着东西的那一条它画不出来，这里朝太阳再走短短一段看有没有挡着 */
    vec2 seams(vec2 uv, vec3 p, float sunny){
      vec2 one = 1./vec2(textureSize(uDepth, 0)); vec3 dx = spot(uv + vec2(one.x, 0.)) - p, ex = p - spot(uv - vec2(one.x, 0.)), dy = spot(uv + vec2(0., one.y)) - p, ey = p - spot(uv - vec2(0., one.y));
      vec3 n = normalize(cross(abs(dx.z) < abs(ex.z) ? dx : ex, abs(dy.z) < abs(ey.z) ? dy : ey)); if (dot(n, p) > 0.) n = -n;
      float px = p.z*2.*uLens.y*one.y, size = max(.6, 1./one.y/1080.), sum = 0., weight = 0.;
      // 只认和这里连着的面：隔着空挡在前面的不算，不然每样东西的轮廓外面都会描一圈黑边
      for (int i = 0; i < 9; i++) { float a = float(i)*2.4 + .4, r = (1.1 + float(i)*.75)*size, w = 1./(1. + r*.35); vec3 q = spot(uv + vec2(cos(a), sin(a))*r*one) - p; float far = length(q); sum += w*max(dot(q/max(far, 1e-6), n) - .1, 0.)*(1. - smoothstep(px*r*3., px*r*7., far)); weight += w; }
      float lit = 1.; vec2 cell = mod(floor(gl_FragCoord.xy), 2.), turn = .5 - cell;
      if (sunny > .02) {
        float long_ = p.z*.045, part = (cell.x + cell.y*2. + .5)/4.; vec3 from = p + n*px*1.5;   // 相邻四个像素各走一份步子，合起来是 48 步
        for (int i = 0; i < 12; i++) { float s = (float(i) + part)/12.; s *= s; vec3 q = from + uSunHere*long_*s; if (q.z < uClip.x) break; vec2 to = q.xy/q.z/uLens*.5 + .5; if (to.x < 0. || to.y < 0. || to.x > 1. || to.y > 1.) break; float gap = q.z - away(to); if (gap > px*.8 && gap < px*4. + long_*(.05 + .3*s)) { lit = smoothstep(.35, 1., s); break; } }
      }
      lit += dFdx(lit)*turn.x; lit = clamp(lit + dFdy(lit)*turn.y, 0., 1.);
      float near = 1. - smoothstep(1000., 3000., p.z/uClip.x);   // 太远的地方深度只剩一格一格，不找缝
      return vec2(1. - clamp(sum/weight*3.6, 0., 1.)*near, lit);
    }
    void main(){
${glass ? '      vec4 skin; vec2 at = throughGlass(vUv, skin);\n' : ''}      vec4 raw = texture2D(uScene, ${at}); vec3 color = max(raw.rgb, vec3(0.));   // 着色器算出的无效值在这里归零，不让虚焦和泛光摊开。取值写在前面、常量写在后面：软件渲染只在这个顺序下得到 0
      if (uUse.x > 0.) {
        vec3 ray = rayAt(${at}), veil = min(throughAir(vec3(0.), uEye, uEye + ray*distanceAt(${at}, ray)), color); color -= veil;   // 隔着雾、霾看过去，暗下去的只是东西自己，前面那层空气照旧亮着。先拿开，压完再放回来
        float here = away(${at}), weight = 0.; vec4 sum = vec4(0.);
        for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
          vec2 uv = ${at} + uContactTexel*vec2(x, y);
          float w = exp(-abs(away(uv) - here)/here*40.) + 1e-3;
          sum += texture2D(uContact, uv)*w; weight += w;
        }
        sum /= weight;
        sum.rgb = sum.rgb*sum.rgb/max(1. - sum.rgb*sum.rgb, .1);
        // 压暗的地方不是死黑：旁边的东西把自己的颜色映过来，再乘上这里自己的颜色。发光的面不压暗
        float top = max(color.r, max(color.g, color.b));
        vec3 dim = ${lamps ? 'color*sum.a' : 'min(color*sum.a + sum.rgb*color/(top + .02)*.45, color + sum.rgb*.05)'};
        // 快到镜头尽头的，或者远到深度只剩一格一格台阶的，都当背景不压暗。否则自己做的天空球上会浮出一圈圈暗纹
        float backdrop = max(smoothstep(.35, .5, here/uClip.y), smoothstep(16000., 24000., here/uClip.x));
        float shaded = 1. - smoothstep(.8, 2.5, top);
        if (uCrevice.x >= 0.) { dim = color*mix(uCrevice, vec3(1.), sum.a); shaded = 1. - smoothstep(8., 14., top); }   // 晒着的白纸是 3 到 5，都压；亮过 14 的是灯和火，不压
        float sunny = sunnyOf(raw.a);                      // 那几成归接触影管，遮蔽压的是剩下的天光和灯光
        vec2 thin = seams(${at}, spot(${at}), sunny);
        if (raw.a > 1.001 && uCrevice.x < 0.) color = mix(color, mix(color, dim*mix(.35, 1., thin.x), 1. - smoothstep(.8, 2.5, top*(1. - sunny)))*(1. - sunny) + color*sunny*thin.y*mix(.55, 1., thin.x), uUse.x*(1. - backdrop));
        else color = mix(color, dim*mix(.5, 1., thin.x), uUse.x*shaded*(1. - backdrop));${lamps ? `
        color += sum.rgb*(color/(top + .25))*uUse.x*(1. - backdrop);   // 映过来的光单独加：亮处的纸也要能染上旁边的颜色` : ''}
        color += veil;
      }
      // 低分辨率的云用九点平均放大。这种抖动图案每 3x3 格正好均匀，所以九点要等权，颗粒才会完全抹平
      vec4 c = vec4(0.);
      for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) c += texture2D(uCloud, ${at} + uTexel*vec2(x, y));
      c /= 9.;
      ${glass ? 'color = uUse.y > 0. ? color*c.a + c.rgb : color;\n      gl_FragColor = vec4(color*skin.a + skin.rgb, 1.);' : 'gl_FragColor = vec4(uUse.y > 0. ? color*c.a + c.rgb : color, 1.);'}
    }`);

  const focusPass = stage({
    ...view, uScene: {value: null}, uFocus: {value: new three.Vector2(1, 0)}, uAspect: {value: 1},
  }, /* glsl */ `
    ${VIEW_GLSL}
    uniform sampler2D uScene; uniform vec2 uFocus; uniform float uAspect;
    const float MAX = .03;
    float away(vec2 uv){ float z = texture2D(uDepth, uv).x; return uClip.x*uClip.y/mix(uClip.y, uClip.x, z); }
    float spread(float z){ return clamp(abs(z - uFocus.x)/z*uFocus.y*.03, 0., MAX); }
    void main(){
      float here = away(vUv), front = here, behind = here;
      if (spread(here) < uFocus.y*.012) for (int i = 0; i < 8; i++) { float a = float(i)*.7854, z = away(vUv + vec2(cos(a), sin(a))*(i%2 == 0 ? 2. : 1.4)/vec2(textureSize(uScene, 0))); front = min(front, z); behind = max(behind, z); }
      if (spread(here) < min(spread(front), spread(behind))) here = front;   // 轮廓上那一点的远近是前后平均出来的，碰巧落在焦点上就会留一圈清楚的细线
      float mine = spread(here), turn = hash_(gl_FragCoord.xy), most = max(mine, uFocus.y*.012);
      // 先看附近最多虚到多大，点全撒在这个范围里。范围不收，虚得轻时只落到两三个点，会变成重影和一簇簇小点
      for (int i = 0; i < 12; i++) {
        float r = sqrt((float(i) + .5)/12.)*MAX, a = float(i)*2.39996 + turn*.5;
        most = max(most, spread(away(vUv + vec2(cos(a)/uAspect, sin(a))*r)));
      }
      float reach = min(MAX, most*1.05 + .0005), soft = reach*.12, many = clamp(444.*reach*reach/(MAX*MAX), 24., 90.);   // 圈小，点也少撒。要密到一粒小亮光虚开还是一个圆，稀了会散成一圈圈小点
      vec3 sum = texture2D(uScene, vUv).rgb; float weight = 1.;
      for (int i = 0; i < 90; i++) {
        if (float(i) >= many) break; float r = sqrt((float(i) + .5)/many)*reach, a = float(i)*2.39996 + turn*.35;
        vec2 uv = vUv + vec2(cos(a)/uAspect, sin(a))*r;
        if (uv.x < 0. || uv.y < 0. || uv.x > 1. || uv.y > 1.) continue;
        float z = away(uv), s = spread(z);
        if (z > here) s = min(s, mine*1.6);                  // 后面虚掉的东西，不能糊到前面清楚的边上
        // 圈边多软，按那个点自己虚多少算。按整圈算，对上焦的也会抹出去两三个像素，白底上的细字、细线就冲淡了
        float edge = min(soft, s*.25) + 1e-6, w = smoothstep(r - edge, r + edge*.4, s);
        if (w <= 0.) continue;
        vec3 c = min(texture2D(uScene, uv).rgb, vec3(10.));
        w *= 1. + min(dot(c, vec3(.33)), 4.)*.6;              // 亮点虚开以后还是亮的
        sum += c*w; weight += w;
      }
      gl_FragColor = vec4(sum/weight, 1.);
    }`);

  const lensPass = stage({
    ...air.uniforms, ...view, ...(extras.follow ? {uHero: {value: new three.Vector4()}, uHeroMove: {value: new three.Vector3()}} : {}),
    uScene: {value: null}, uViewProjection: {value: new three.Matrix4()}, uBefore: {value: new three.Matrix4()},
    uDrop: {value: new three.Vector3()}, uRadii: {value: new three.Vector3()}, uPixel: {value: 1 / 1080}, uGlint: {value: 0}, uOwn: {value: new three.Vector3()},
  }, /* glsl */ `
    ${AIR_GLSL}
    ${VIEW_GLSL}
    uniform sampler2D uScene; uniform mat4 uViewProjection; uniform mat4 uBefore; uniform vec3 uDrop; uniform vec3 uRadii; uniform float uPixel; uniform float uGlint; uniform vec3 uOwn;${extras.follow ? /* glsl */ `
    uniform vec4 uHero; uniform vec3 uHeroMove;
    /** 这里是不是主角那一团 */
    float heroHere(vec3 p){ return 1. - smoothstep(uHero.w, uHero.w*1.25, length(p - uHero.xyz)); }` : ''}
    /** 往某个方向看过去是什么：画面里有就取画面，出了画面用天空或地面的底色 */
    vec3 surroundings(vec3 d){
      vec3 ground = uHorizon*.34 + uZenith*.8;
      vec3 far = mix(ground, skyColor(d), smoothstep(-.25, .06, d.y));
      vec4 p = uViewProjection*vec4(d, 0.);
      if (p.w <= 0.) return far;
      vec2 uv = p.xy/p.w*.5 + .5;
      vec2 inside = smoothstep(vec2(0.), vec2(.12), uv)*smoothstep(vec2(1.), vec2(.88), uv);
      vec3 near = texture2D(uScene, uv).rgb;
      return mix(far, min(near, vec3(9.)), inside.x*inside.y);
    }
    void main(){
      vec3 ray = rayAt(vUv);
      float far = distanceAt(vUv, ray);
      // 运动模糊：这个点在上一瞬间落在屏幕哪里，就沿这段路取平均
      ${extras.follow ? /* glsl */ `vec3 point = uEye + ray*far;
      float mine = heroHere(point);
      vec4 was = uBefore*vec4(point - uHeroMove*mine, 1.);` : 'vec4 was = uBefore*vec4(uEye + ray*far, 1.);'}
      vec2 move = was.w > 0. ? (vUv - (was.xy/was.w*.5 + .5)) : vec2(0.);
      float size = length(move);
      move *= min(1., .045/max(size, 1e-5));
      vec3 color = vec3(0.);
      float shift = hash_(gl_FragCoord.xy) - .5;
      if (size > .0006) {
        ${extras.follow ? /* glsl */ `float count = 0.;
        for (int i = 0; i < ${taps}; i++) {
          vec2 uv = vUv - move*((float(i) + .5 + shift)/${taps}. - .5);
          vec3 toward = rayAt(uv);
          float same = 1. - abs(heroHere(uEye + toward*distanceAt(uv, toward)) - mine); // 主角不拖进背景，背景也不糊到主角身上
          color += texture2D(uScene, uv).rgb*same; count += same;
        }
        color = count > .5 ? color/count : texture2D(uScene, vUv).rgb;` : /* glsl */ `for (int i = 0; i < ${taps}; i++) color += texture2D(uScene, vUv - move*((float(i) + .5 + shift)/${taps}. - .5)).rgb;
        color /= ${taps}.;`}
      } else color = texture2D(uScene, vUv).rgb;

      // 透镜：一颗真的水珠或玻璃珠。光进去折一次，出来再折一次，所以里面的世界是倒的。
      if (uRadii.x > .0005) {
        vec3 o = (uEye - uDrop)/uRadii;
        vec3 r = ray/uRadii;
        float a = dot(r, r), b = dot(o, r), c = dot(o, o) - 1.;
        float miss = sqrt(max(dot(o, o) - b*b/a, 0.));
        float t = (-b - sqrt(max(b*b - a*c, 0.)))/a;
        float soft = uPixel*max(t, .01)/uRadii.x*1.2;
        float cover = (1. - smoothstep(1. - soft, 1. + soft, miss))*step(0., t)*smoothstep(-.004, .004, far - t);
        if (cover > 0.) {
          vec3 p = o + r*t;
          vec3 n = normalize(p/uRadii);
          vec3 inner = refract(ray, n, 1./1.333);
          vec3 q = inner/uRadii;
          vec3 back = p - q*2.*dot(p, q)/dot(q, q);
          vec3 m = normalize(back/uRadii);
          vec3 leave = refract(inner, -m, 1.333);
          if (dot(leave, leave) < .01) leave = reflect(inner, -m);
          vec3 mirror = reflect(ray, n);
          float rim = 1. - max(dot(-ray, n), 0.);
          float fresnel = .02 + .98*pow(rim, 5.);
          vec3 inside = surroundings(leave)*vec3(.92, .985, 1.02);
          inside *= 1. - .5*smoothstep(.72, .97, rim);        // 贴边的光被弯走，留下一圈深色，水滴的轮廓靠它
          vec3 bead = mix(inside, surroundings(mirror)*1.15, fresnel);
          bead += uSunColor*(7.*pow(max(dot(mirror, uSun), 0.), 1400.) + .5*pow(max(dot(leave, uSun), 0.), 90.));
          // 左上方一点柔和的天光高光，让球面读得出来
          vec3 sky = normalize(vec3(-.45, .8, .42));
          bead += (uZenith*2.5 + uHorizon)*1.5*pow(max(dot(mirror, sky), 0.), 90.);
          bead += uOwn*uGlint*(.16 + .75*pow(1. - rim, 2.5));   // 片子给了它自己的光
          color = mix(color, bead, cover);
        }
        // 很淡的一圈光，它变小时观众仍找得到。给了自己的光就用自己的，太阳什么颜色都看得见
        vec3 halo = uOwn.r + uOwn.g + uOwn.b > 0. ? uOwn*(.05/(1. + pow(miss*.42, 2.6))) : uSunColor*(.035/(1. + pow(miss*.55, 3.)));
        color += halo*uGlint*step(0., -b)*smoothstep(-.1, .1, far + b/a);
      }
      gl_FragColor = vec4(color, 1.);
    }`);

  /** 甩镜头的长糊（机位带 whip 时才走）：先隔开取 12 点，再把两点之间填满，拉得再长也不出重影 */
  const whipPass = stage({...view, uScene: {value: null}, uBefore: {value: new three.Matrix4()}, uMost: {value: 0}, uSpan: {value: 1}, uShift: {value: 0}}, /* glsl */ `
    ${VIEW_GLSL}
    uniform sampler2D uScene; uniform mat4 uBefore; uniform float uMost; uniform float uSpan; uniform float uShift;
    void main(){
      vec3 ray = rayAt(vUv);
      vec4 was = uBefore*vec4(uEye + ray*distanceAt(vUv, ray), 1.);
      vec2 move = was.w > 0. ? (vUv - (was.xy/was.w*.5 + .5)) : vec2(0.);
      move *= min(1., uMost/max(length(move), 1e-5))*uSpan;
      float shift = (hash_(gl_FragCoord.xy) - .5)*uShift, count = 0.;
      vec3 sum = vec3(0.);
      for (int i = 0; i < 12; i++) {
        vec2 uv = vUv - move*((float(i) + .5 + shift)/12. - .5);
        if (uv.x < 0. || uv.y < 0. || uv.x > 1. || uv.y > 1.) continue;
        sum += texture2D(uScene, uv).rgb; count += 1.;
      }
      gl_FragColor = vec4(count > 0. ? sum/count : texture2D(uScene, vUv).rgb, 1.);
    }`);

  const downPass = stage({uSource: {value: null}, uLit: {value: null}, uTexel: {value: new three.Vector2()}, uFirst: {value: 0}, uFrom: {value: 0}}, /* glsl */ `
    ${SUNNY_GLSL}
    uniform sampler2D uSource; uniform sampler2D uLit; uniform vec2 uTexel; uniform float uFirst; uniform float uFrom; varying vec2 vUv;
    vec3 bright(vec3 c){ return ${rich ? 'uFrom > 0. ? c*smoothstep(uFrom*.6, uFrom*1.6, max(c.r, max(c.g, c.b))) : ' : ''}c; }   // 只留亮处
    vec4 take(vec2 o){   // 透明通道里另带一份给下面测光用：只算太阳直接照在实物上的那几成。文字页的底色、灯、彩虹这种自己发亮的不算，它们本来就该那么亮
      vec4 v = max(texture2D(uSource, vUv + o*uTexel), vec4(0.)); if (uFirst < .5) return v;
      vec3 c = min(v.rgb, vec3(12.)); return vec4(bright(c), dot(c, vec3(.2126, .7152, .0722))*sunnyOf(texture2D(uLit, vUv + o*uTexel).a));
    }
    void main(){ gl_FragColor = (take(vec2(-1., -1.)) + take(vec2(1., -1.)) + take(vec2(-1., 1.)) + take(vec2(1., 1.)))*.25; }`);
  const upPass = stage({uSource: {value: null}, uSmall: {value: null}, uTexel: {value: new three.Vector2()}}, /* glsl */ `
    uniform sampler2D uSource; uniform sampler2D uSmall; uniform vec2 uTexel; varying vec2 vUv;
    void main(){
      vec3 c = texture2D(uSmall, vUv).rgb*.25;
      c += (texture2D(uSmall, vUv + uTexel*vec2(1., 0.)).rgb + texture2D(uSmall, vUv - uTexel*vec2(1., 0.)).rgb
          + texture2D(uSmall, vUv + uTexel*vec2(0., 1.)).rgb + texture2D(uSmall, vUv - uTexel*vec2(0., 1.)).rgb)*.125;
      c += (texture2D(uSmall, vUv + uTexel).rgb + texture2D(uSmall, vUv - uTexel).rgb
          + texture2D(uSmall, vUv + uTexel*vec2(1., -1.)).rgb + texture2D(uSmall, vUv + uTexel*vec2(-1., 1.)).rgb)*.0625;
      gl_FragColor = vec4(mix(texture2D(uSource, vUv).rgb, c, .62), 1.);
    }`);
  /** 测光：周围一大圈里，亮的那些地方平均有多亮（红），占了多大一片（绿）。暗的不算进平均，亮东西的边上才不会多出一圈光 */
  const meterPass = stage({uSource: {value: null}, uExposure: {value: 1}}, /* glsl */ `
    uniform sampler2D uSource; uniform float uExposure; varying vec2 vUv;
    void main(){
      float sum = 0., many = 1e-4, all = 0.;
      for (int i = 0; i < 49; i++) {
        vec2 o = vec2(i%7, i/7) - 3.;
        float bright = min(texture2D(uSource, vUv + o*vec2(.036, .064)).a*uExposure, 3.5), near = exp(-dot(o, o)*.12), w = smoothstep(.6, 1.6, bright)*near;
        sum += bright*w; many += w; all += near;
      }
      gl_FragColor = vec4(sum/many, many/all, 0., 1.);
    }`);
  const raysPass = stage({uSource: {value: null}, uSunAt: {value: new three.Vector2()}, uStrength: {value: 0}}, /* glsl */ `
    uniform sampler2D uSource; uniform vec2 uSunAt; uniform float uStrength; varying vec2 vUv;
    float hash_(vec2 p){ return fract(52.9829189*fract(dot(p, vec2(.06711056, .00583715)))); }
    void main(){
      vec2 toSun = (uSunAt - vUv)*.72;
      float shift = hash_(gl_FragCoord.xy);
      vec3 sum = vec3(0.); float weight = 0.;
      for (int i = 0; i < 18; i++) {
        float u = (float(i) + shift)/18.;
        vec3 c = texture2D(uSource, vUv + toSun*u).rgb;
        float w = 1. - u*.7;
        sum += max(c - vec3(.75), vec3(0.))*w; weight += w;
      }
      gl_FragColor = vec4(min(sum/weight, vec3(2.))*uStrength*exp(-dot(vUv - uSunAt, vUv - uSunAt)*2.2), 1.);
    }`);
  const gradePass = stage({
    uScene: {value: null}, uBloom: {value: null}, uRays: {value: null}, uMeter: {value: null}, uFrame: {value: 0},
    uGrade: {value: new three.Vector4()}, uSaturation: {value: 1}, uTone: {value: 1}, uCurve: {value: 0}, uAspect: {value: 16 / 9}, uHold: {value: 0},
    uFrom: {value: 0}, uContrast: {value: 1}, uShadows: {value: new three.Vector3()}, uHighlights: {value: new three.Vector3()},
  }, /* glsl */ `
    uniform sampler2D uScene; uniform sampler2D uBloom; uniform sampler2D uRays; uniform sampler2D uMeter; uniform float uFrame; uniform vec4 uGrade; uniform float uSaturation; uniform float uTone; uniform float uCurve; uniform float uAspect; uniform float uHold;
    uniform float uFrom; uniform float uContrast; uniform vec3 uShadows; uniform vec3 uHighlights;
    varying vec2 vUv;
    // 软曲线：暗处和中间跟胶片一样，往亮处去不提前压平，所以白东西照亮了还带着光的颜色。最后一小截慢慢收，再亮也还分得出一点层次
    vec3 softCurve(vec3 v){
      v = mat3(.92, .036, .012, .07, .954, .078, .01, .01, .91)*max(v, vec3(1e-6));  // 特别艳的光互相漏一点，亮到头才不会剩一块纯色。红的往绿里漏得多，亮起来是往橙走，不发粉
      float top = max(v.r, max(v.g, v.b)), vivid = 1. - min(v.r, min(v.g, v.b))/top;
      vec4 x = max(log(vec4(v, top)/.194)*1.17, vec4(-8.)), up = step(vec4(0.), x), k = 1. + .3*up;
      x += .06*x*x*(1. - up);                                       // 暗处放软一点，夜里的东西才看得见
      vec4 y = .5 + k*(1./(1. + exp(-x/k)) - .5), over = max(y - .93, 0.);
      y = min(y, vec4(.93)) + .07*(1. - exp(-over/.07));            // 白纸、白底、发光的东西要到得了白。晒过头的墙和雪归上面那一步收，这里不替它压
      float keep = .35*vivid*(1. - smoothstep(5., 16., top));       // 越艳越要留住自己的颜色，不然落日的天、灯笼一亮就成了柠檬黄；日轮、灯芯这种光源自己照旧亮到发白
      return pow(mix(y.rgb, pow(v/top, vec3(1./2.2))*y.a, keep), vec3(2.2));
    }
    // 胶片响应曲线（ACES 的常用拟合）：高光柔和地收住，不会一片死白
    vec3 filmCurve(vec3 v){
      v = mat3(.59719, .076, .0284, .35458, .90834, .13383, .04823, .01566, .83777)*v;
      vec3 a = v*(v + .0245786) - .000090537;
      vec3 b = v*(.983729*v + .4329510) + .238081;
      return clamp(mat3(1.60475, -.10208, -.00327, -.53108, 1.10813, -.07276, -.07367, -.00605, 1.07602)*(a/b), 0., 1.);
    }
    uint mixBits(uvec3 v){ uint h = v.x*0x9e3779b1u ^ v.y*0x85ebca6bu ^ v.z*0xc2b2ae35u; h ^= h >> 15u; h *= 0x7feb352du; h ^= h >> 13u; h *= 0x846ca68bu; h ^= h >> 16u; return h; }
    float noise_(uint salt){ return float(mixBits(uvec3(uvec2(gl_FragCoord.xy), uint(uFrame)*7u + salt)) >> 8u)/16777216.; }
    void main(){
      vec3 c = max(texture2D(uScene, vUv).rgb, vec3(0.));
      c = ${rich ? 'uFrom > 0. ? c + texture2D(uBloom, vUv).rgb*uGrade.y + texture2D(uRays, vUv).rgb : ' : ''}mix(c, texture2D(uBloom, vUv).rgb, uGrade.y) + texture2D(uRays, vUv).rgb;
      c *= uGrade.x;
      // 拍雪地、白墙要压一档曝光。这里照做：一整片都过亮，就整片往回收，里面的明暗和纹理一点不少，不会被曲线压成一张白纸。旁边暗的地方不动，小块的高光、水面的碎光也不动
      vec2 meter = texture2D(uMeter, vUv).rg;
      c *= mix(1., pow(max(meter.r, 1.), -uHold*smoothstep(.06, .3, meter.g)), smoothstep(.5, 1.6, dot(c, vec3(.2126, .7152, .0722))));
      ${rich ? 'c = .18*pow(max(c, 0.)/.18, vec3(uContrast));   // 反差以中灰为轴拉开' : ''}
      c = uCurve > 1.5 ? c/(1. + max(c - .72, 0.)*.45) : uCurve > .5 ? filmCurve(c*1.55) : softCurve(c);
      float grey = dot(c, vec3(.2126, .7152, .0722));
      c = mix(vec3(grey), c, uSaturation);
      // 暗部推一点蓝绿，亮部推一点暖，整片的色调靠这一步统一
      c += vec3(-.006, .002, .010)*uTone*(1. - smoothstep(0., .35, grey));
      c = mix(c, c*vec3(1.02, 1., .965), uTone*smoothstep(.45, 1., grey));
      ${rich ? 'c *= mix(uShadows, uHighlights, smoothstep(.02, .6, grey));' : ''}
      c = max(c, 0.); if (uCurve < 1.5) c = min(c, .94) + .06*(1. - exp(-max(c - .94, 0.)/.06));   // 偏色、饱和会把某一个颜色先推到顶，顶住了那一块就是平的。最后一截也慢慢收
      c = mix(c*12.92, 1.055*pow(c, vec3(1./2.4)) - .055, step(vec3(.0031308), c));
      c *= 1. - uGrade.z*smoothstep(.2, .95, length((vUv - .5)*vec2(uAspect, 1.))*2./length(vec2(uAspect, 1.)));   // 暗角放在最后压，白的地方也压得下去；放在曲线前面，白的一压又被抬回来
      float level = dot(c, vec3(.2126, .7152, .0722)), grain = (noise_(1u) + noise_(2u) - 1.)*uGrade.w*(.5 + 2.*level*(1. - level));   // 颗粒落在不明不暗的地方，全黑全白减半
      float dither = (noise_(3u) - noise_(4u))/255.;
      gl_FragColor = vec4(clamp(c + grain + dither, 0., 1.), 1.);
    }`);

  // ------------------------------------------------------------ 画布
  const hdr = () => new three.WebGLRenderTarget(4, 4, {type: three.HalfFloatType, depthBuffer: false});
  const contactTarget = new three.WebGLRenderTarget(4, 4, {depthBuffer: false});
  const volumeTarget = hdr();
  const merged = hdr();
  const lensed = hdr();
  const LEVELS = 6;
  const downs = Array.from({length: LEVELS}, hdr);
  const ups = Array.from({length: LEVELS - 1}, hdr);
  const rays = hdr();
  const meter = hdr();
  const focused = hdr();
  const whipped = [hdr(), hdr()];
  let ready = false; // 甩镜头的那一遍备好料没有，不影响画面
  const targets = [contactTarget, volumeTarget, merged, focused, lensed, ...downs, ...ups, rays, meter, ...whipped];
  const resize = (target: THREE.WebGLRenderTarget, width: number, height: number) => {
    const w = Math.max(2, Math.round(width));
    const h = Math.max(2, Math.round(height));
    if (target.width !== w || target.height !== h) target.setSize(w, h);
  };
  const sunPoint = new three.Vector3();
  const forward = new three.Vector3(), flip = new three.Vector3(1, 1, -1);

  return {
    /** area 是只要画面里的这一块（门里那一边，见 doors.ts），不写是整幅。bare 是版面先不盖，等两边合好再说 */
    render({renderer, color, depth, target, camera, width, height, clock, area, bare}: Parameters<Awaited<ReturnType<CreateHdrPass<ComponentProps>>>['render']>[0] & {area?: Area; bare?: boolean}) {
      const lens = camera as THREE.PerspectiveCamera;
      const t = clock.worldFrame / clock.fps;
      const path = pathFor(world, clock.props.beats);
      const now = path.cameraAt(t), graded = gradeAt(t, path);
      const GRADE = now.over ? {...graded, exposure: graded.exposure * now.over} : graded; // 镜头表里写了撞过来
      const light = path.lightAt?.(t) ?? PLAIN_LIGHT;
      air.update(light, t);
      const draw = (material: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget) => {
        quad.material = material;
        renderer.setRenderTarget(to);
        if (area) {
          renderer.clear();   // 这一块外面不留上一次画的东西
          cropTo(to, area);
          renderer.setRenderTarget(to);
        }
        renderer.render(scene, flat);
        to.scissorTest = false;
      };
      /** 放在单独图层的东西，补画到这张上 */
      const over = (to: THREE.WebGLRenderTarget, ...layers: number[]) => {
        const {mask} = lens.layers;
        lens.layers.disableAll();
        for (const layer of layers) lens.layers.enable(layer);
        renderer.setRenderTarget(to);
        renderer.render(root, lens);
        lens.layers.mask = mask;
      };
      const autoClear = renderer.autoClear;
      renderer.autoClear = false;

      view.uDepth.value = depth ?? null;
      view.uEye.value.setFromMatrixPosition(lens.matrixWorld);
      view.uForward.value.copy(forward.set(0, 0, -1).transformDirection(lens.matrixWorld));
      view.uClip.value.set(lens.near, lens.far);
      const viewProjection = lensPass.uniforms.uViewProjection!.value as THREE.Matrix4;
      viewProjection.multiplyMatrices(lens.projectionMatrix, lens.matrixWorldInverse);
      const [wide, , , , , tall, , , offX, offY] = lens.projectionMatrix.elements as unknown as number[];
      view.uViewAcross.value.setFromMatrixColumn(lens.matrixWorld, 0).divideScalar(wide!);
      view.uViewAbove.value.setFromMatrixColumn(lens.matrixWorld, 1).divideScalar(tall!);
      view.uViewAhead.value.copy(view.uForward.value).addScaledVector(view.uViewAcross.value, offX!).addScaledVector(view.uViewAbove.value, offY!);

      // 1、2 接触处的暗和体积
      const contact = depth ? GRADE.contact : 0;
      const foggy = Boolean(volumePass && extras.volume!.update(path, t));
      if (contact > 0) {
        resize(contactTarget, width / 2, height / 2);
        contactPass.uniforms.uScene!.value = color;
        contactPass.uniforms.uTexel!.value.set(1 / width, 1 / height);
        const tall = Math.tan((lens.fov * Math.PI) / 360);
        contactPass.uniforms.uLens!.value.set(tall * lens.aspect, tall);
        mergePass.uniforms.uLens!.value.set(tall * lens.aspect, tall);
        (mergePass.uniforms.uSunHere!.value as THREE.Vector3).set(...light.sun).transformDirection(lens.matrixWorldInverse).multiply(flip);
        draw(contactPass, contactTarget);
      }
      if (foggy) {
        resize(volumeTarget, width * VOLUME_SCALE, height * VOLUME_SCALE);
        draw(volumePass!, volumeTarget);
      }
      // 这一遍总要走：没有接触处的暗和体积时它只照抄画面，顺带在虚焦和运动模糊之前去掉无效值
      resize(merged, width, height);
      mergePass.uniforms.uScene!.value = color;
      mergePass.uniforms.uCloud!.value = volumeTarget.texture;
      mergePass.uniforms.uContact!.value = contactTarget.texture;
      mergePass.uniforms.uTexel!.value.set(1 / volumeTarget.width, 1 / volumeTarget.height);
      mergePass.uniforms.uContactTexel!.value.set(1 / contactTarget.width, 1 / contactTarget.height);
      mergePass.uniforms.uUse!.value.set(contact, foggy ? 1 : 0);
      mergePass.uniforms.uCrevice!.value.set(...(GRADE.crevice ?? [-1, 0, 0]));   // 第一个数是负的就是没写
      draw(mergePass, merged);
      merged.texture.userData.depth = depth;   // 尘土碰到实物要软着消失
      over(merged, DUST_LAYER);
      let picture = merged.texture;

      // 对焦
      const focus = extras.focus?.(path, t);
      if (depth && focus && focus.blur > 0) {
        resize(focused, width, height);
        focusPass.uniforms.uScene!.value = picture;
        focusPass.uniforms.uFocus!.value.set(focus.distance, focus.blur);
        focusPass.uniforms.uAspect!.value = width / height;
        draw(focusPass, focused);
        picture = focused.texture;
      }

      // 3 透镜和运动模糊
      resize(lensed, width, height);
      const shutter = (now.whip ? mix(GRADE.shutter, Math.max(GRADE.shutter, 1), now.whip) : GRADE.shutter) / clock.fps; // 甩得越猛快门开得越大，前后两帧的糊首尾相接
      const earlier = path.cameraAt(Math.max(0, t - shutter), t);
      const pose = earlier.shot === now.shot ? earlier : now; // 刚切过来的一帧，上一瞬间是别的镜头，不能拿来糊
      before.fov = pose.fov;
      before.aspect = lens.aspect;
      before.near = lens.near;
      before.far = lens.far;
      before.position.set(...pose.eye);
      before.up.set(...pose.up);
      before.lookAt(...pose.look);
      before.updateProjectionMatrix();
      before.updateMatrixWorld(true);
      const last = lensPass.uniforms.uBefore!.value as THREE.Matrix4;
      last.multiplyMatrices(before.projectionMatrix, before.matrixWorldInverse);
      if (now.whip || (now.whip === 0 && !ready)) {
        const {uScene, uBefore, uMost, uSpan, uShift} = whipPass.uniforms;
        (uBefore!.value as THREE.Matrix4).copy(last);
        uMost!.value = mix(0.045, 0.42, now.whip);
        whipped.forEach((target, i) => {
          resize(target, now.whip ? width : 2, now.whip ? height : 2);
          uScene!.value = i ? whipped[0]!.texture : picture;
          uSpan!.value = i ? 1 / 12 : 1;
          uShift!.value = i;
          draw(whipPass, target);
        });
        ready = true;
        if (now.whip) {
          picture = whipped[1]!.texture;
          last.copy(viewProjection); // 已经糊过，下面不再糊
        }
      }
      if (extras.follow) {
        const hero = extras.follow(path, t);
        const was = pose === now || now.whip ? hero.at : extras.follow(path, Math.max(0, t - shutter)).at;
        (lensPass.uniforms.uHero!.value as THREE.Vector4).set(...hero.at, hero.radius);
        (lensPass.uniforms.uHeroMove!.value as THREE.Vector3).set(hero.at[0] - was[0], hero.at[1] - was[1], hero.at[2] - was[2]);
      }
      const bead = extras.lens?.(path, t);
      lensPass.uniforms.uScene!.value = picture;
      if (bead) lensPass.uniforms.uDrop!.value.set(...bead.position);
      lensPass.uniforms.uRadii!.value.set(...(bead?.radii ?? [0, 0, 0]));
      lensPass.uniforms.uPixel!.value = (2 * Math.tan((lens.fov * Math.PI) / 360)) / height;
      lensPass.uniforms.uGlint!.value = bead?.glint ?? 0;
      lensPass.uniforms.uOwn!.value.set(...(bead?.light ?? [0, 0, 0]));
      draw(lensPass, lensed);

      // 4 光点。它在单独的图层，主画面没画，这里补上
      over(lensed, FRONT_LAYER);

      // 5 泛光：逐级缩小再逐级放大
      let source: THREE.Texture = lensed.texture;
      let sourceWidth = width;
      let sourceHeight = height;
      downs.forEach((level, i) => {
        resize(level, width / 2 ** (i + 1), height / 2 ** (i + 1));
        downPass.uniforms.uSource!.value = source;
        downPass.uniforms.uTexel!.value.set(0.5 / sourceWidth, 0.5 / sourceHeight);
        downPass.uniforms.uFirst!.value = i === 0 ? 1 : 0;
        downPass.uniforms.uLit!.value = color;
        downPass.uniforms.uFrom!.value = GRADE.bloomFrom ?? 0;
        draw(downPass, level);
        source = level.texture;
        sourceWidth = level.width;
        sourceHeight = level.height;
      });
      let small = downs[LEVELS - 1]!;
      for (let i = LEVELS - 2; i >= 0; i -= 1) {
        const level = ups[i]!;
        resize(level, downs[i]!.width, downs[i]!.height);
        upPass.uniforms.uSource!.value = downs[i]!.texture;
        upPass.uniforms.uSmall!.value = small.texture;
        upPass.uniforms.uTexel!.value.set(1 / small.width, 1 / small.height);
        draw(upPass, level);
        small = level;
      }
      sunPoint.set(...light.sun).multiplyScalar(lens.far * 0.5).add(view.uEye.value).project(lens);
      const offScreen = Math.max(Math.abs(sunPoint.x), Math.abs(sunPoint.y));
      // 太阳正好在镜头侧面（比如镜头平视、太阳在头顶）时投影没有解，算不在画面里，否则整幅会变黑
      const ahead = Number.isFinite(offScreen) && forward.dot(view.uForward.value) > 0 && sunPoint.z < 1;
      if (!ahead) sunPoint.set(0, 0, 0);
      resize(rays, downs[1]!.width, downs[1]!.height);
      raysPass.uniforms.uSource!.value = downs[1]!.texture;
      raysPass.uniforms.uSunAt!.value.set(sunPoint.x * 0.5 + 0.5, sunPoint.y * 0.5 + 0.5);
      raysPass.uniforms.uStrength!.value = ahead ? GRADE.rays * Math.max(0, 1 - Math.max(0, offScreen - 0.9) * 1.4) : 0;
      draw(raysPass, rays);

      // 6 测光、调色
      resize(meter, downs[4]!.width, downs[4]!.height);
      meterPass.uniforms.uSource!.value = downs[4]!.texture;
      meterPass.uniforms.uExposure!.value = graded.exposure;   // 镜头表里故意冲亮的那一下不算，照样冲得白
      draw(meterPass, meter);
      gradePass.uniforms.uScene!.value = lensed.texture;
      gradePass.uniforms.uBloom!.value = ups[0]!.texture;
      gradePass.uniforms.uRays!.value = rays.texture;
      gradePass.uniforms.uMeter!.value = meter.texture;
      gradePass.uniforms.uFrame!.value = clock.worldFrame;
      gradePass.uniforms.uGrade!.value.set(GRADE.exposure, GRADE.bloom, GRADE.vignette, GRADE.grain);
      gradePass.uniforms.uSaturation!.value = GRADE.saturation;
      gradePass.uniforms.uTone!.value = GRADE.tone ?? 1;
      gradePass.uniforms.uCurve!.value = ['soft', 'film', 'plain'].indexOf(GRADE.curve ?? 'soft');
      gradePass.uniforms.uHold!.value = GRADE.curve === 'plain' ? 0 : GRADE.hold ?? NEUTRAL.hold;
      gradePass.uniforms.uFrom!.value = GRADE.bloomFrom ?? 0;
      gradePass.uniforms.uContrast!.value = GRADE.contrast ?? 1;
      gradePass.uniforms.uShadows!.value.set(...(GRADE.shadows ?? [1, 1, 1]));
      gradePass.uniforms.uHighlights!.value.set(...(GRADE.highlights ?? [1, 1, 1]));
      gradePass.uniforms.uAspect!.value = width / height;
      draw(gradePass, target);

      // 7 版面
      if (!bare) {
        cropTo(target, area);
        layPages(renderer, root, lens, target, Math.min(1, GRADE.exposure * 4));
        target.scissorTest = false;
      }
      renderer.autoClear = autoClear;
    },
    dispose() {
      for (const one of [...targets, ...materials]) one.dispose();
      noise.dispose();
      slope.dispose();
      extras.volume?.dispose?.();
      quad.geometry.dispose();
    },
  };
}) satisfies CreateHdrPass<ComponentProps>, {pages: true});
