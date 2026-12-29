/**
 * 两套身体的料子：呢子、皮肤、头发、皮鞋。figurebody.ts 每个顶点带 vBake：x 缝里多暗，y 是棱还是沟，z 离缝线多远。
 * 手工上色的微缩模型看着贵，靠三样：沟里积着深色，棱上磨得浅一点，远看是一块颜色、近看有细绒。
 */
import type {Hat} from './figurehat';
import {RAISED} from './actorface';
import {hex, type V3} from './maths';
import type {Matter} from './solids';

type Look = Omit<Matter, 'geometry'>;
const f = (x: number) => x.toFixed(5);
const v = (c: V3) => `vec3(${c.map(f).join()})`;

/** 细花纹单用一张图会一排排重复。斜着取两份，按大块深浅换着用，就看不出来了 */
const WILD = /* glsl */ `
  const mat3 TURN_A = mat3(.36, -.8, .48, .48, .6, .64, -.8, 0., .6), TURN_B = mat3(.6, .64, .48, 0., .6, -.8, -.8, .48, .36);
  vec4 wild(float s){ vec3 m = normalize(vOwnN); return mix(noiseOn(TURN_A*vOwn*s, TURN_A*m), noiseOn(TURN_B*vOwn*s*.83 + 3.7, TURN_B*m), smoothstep(.42, .58, ownNoise(3.7).a)); }
  // 纱线：把花纹顺着两个斜向各拉长几倍，叠起来就是一根根短毛交错着，不是一团团霜
  const vec3 WARP = vec3(.62, .72, .31), WEFT = vec3(-.7, .62, .34);
  vec3 combed(vec3 along, float s){ return (vOwn - along*dot(vOwn, along)*.62)*s; }
  // 沾在呢子上的短毛：每格最多一根，长短、朝向、弯度都不一样。朝哪面就在哪面上铺
  float lintOn(vec2 p){ vec2 c = floor(p), q = fract(p) - .5; vec3 r = fract(sin(vec3(dot(c, vec2(127.1, 311.7)), dot(c, vec2(269.5, 183.3)), dot(c, vec2(419.2, 371.9))))*43758.5453);
    float a = r.x*6.2832; vec2 d = vec2(cos(a), sin(a)); q -= (r.yz - .5)*.36; float u = clamp(dot(q, d), -.27, .27); q += vec2(-d.y, d.x)*(u*u*(r.z*6. - 3.));
    float w = fwidth(p.x) + fwidth(p.y); return (1. - smoothstep(.02, .045 + w*.7, length(q - d*u)))*step(.7, fract(r.y*7.3))*(1. - smoothstep(.35, 1.1, w)); }
  float lint(float s){ vec3 m = abs(vOwnN), p = vOwn*s; vec2 q = m.z > max(m.x, m.y) ? p.xy : m.x > m.y ? p.zy + 31.7 : p.xz + 57.3; return max(lintOn(q), .7*lintOn(q*1.37 + 9.1)); }
  vec3 yarnBump(vec3 n, vec3 along, float s, float high){ return bumped(n, combed(along, s), high*vUnit, normalize(vOwnN)); }`;
/** 地面返上来的光：下巴、袖底、裤裆不会一片死黑 */
const BOUNCE = 'glow += albedo*(uHorizon*.6 + uZenith*.9)*smoothstep(.45, -1., n.y)*mix(.35, 1., vBake.x);';

/** 呢子、毛衣、粗布。worn 是棱上磨白多少，nap 是绒有多细，fuzz 是沾了多少短毛，seam 是缝线多宽 */
export const felt = ({color, worn = 0.5, nap = 1, seam = 0.0011, fuzz = 0.3}: {color: V3; worn?: number; nap?: number; seam?: number; fuzz?: number}): Look => ({
  color, roughness: 0.96, declare: RAISED + WILD,
  surface: /* glsl */ `{
    vec3 m = normalize(vOwnN);
    vec4 mass = ownNoise(2.6), mid = wild(13.), warp = noiseOn(combed(WARP, ${f(128 * nap)}), m), weft = noiseOn(combed(WEFT, ${f(128 * nap)}), m);
    float yarn = max(warp.b, weft.b)*.6 + (warp.g + weft.g)*.2;
    albedo *= (.92 + .16*mass.r)*(.95 + .1*mid.r)*(.4 + 1.12*yarn);
    float fleck = lint(${f(150 * nap)})*(.3 + 1.2*smoothstep(.45, .7, mid.a));
    albedo = mix(albedo, albedo*1.2 + vec3(.05, .043, .034), min(fleck*${f(fuzz)}, 1.));
    float edge = smoothstep(.04, .5, vBake.y), dip = smoothstep(.02, .45, -vBake.y);
    albedo = mix(albedo, albedo*1.35 + vec3(.05, .044, .034), ${f(worn)}*edge*(.2 + .7*smoothstep(.4, .7, mid.g))*(.3 + .8*yarn));
    // 缝线到头的地方远近会突然跳开，那几个三角形上不画
    float sewn = 1. - smoothstep(2., 4., fwidth(vBake.z)/max(length(fwidth(vOwn)), 1e-7));
    float line = sewn*(1. - smoothstep(${f(seam * 0.4)}, ${f(seam)}, abs(vBake.z)));
    albedo *= (1. - .28*dip)*(1. - .45*line);
    albedo *= mix(vec3(.62, .59, .6), vec3(1.), vBake.x);
    open = mix(.62, 1., vBake.x);
    float rim = 1. - max(dot(n, normalize(cameraPosition - vWorld)), 0.);
    albedo *= 1. + .6*rim*rim*rim;
    n = yarnBump(yarnBump(n, WARP, ${f(150 * nap)}, .0002), WEFT, ${f(150 * nap)}, .0002);
    n = raised(n, mix(1., smoothstep(0., ${f(seam * 2.4)}, abs(vBake.z)), sewn)*.0009*vUnit);
    ${BOUNCE}
  }`,
});
/** 罗纹边：vUvs.x 是绕到第几道，vUvs.y 是在不在边上 */
export const HEMLINE = '{ float far = abs(vUvs.x); albedo *= 1. - .3*(1. - smoothstep(.0003, .001, far)); n = raised(n, smoothstep(0., .0026, far)*.0009*vUnit); }';
export const RIBS = 'n = ribbed(n, vUvs.x, smoothstep(.6, 1., vUvs.y)*.00026*vUnit); albedo *= 1. - .1*smoothstep(.6, 1., vUvs.y)*(.5 - .5*cos(vUvs.x))*fadeDetail(vec2(vUvs.x/6.2832));';

/** 皮肤：匀净，带一点手工上过色的深浅。凹处偏红，不是偏黑。size 是头有多大，花纹跟着它 */
export const flesh = (color: V3, size: number): Look => {
  const s = (x: number) => f(x * 0.16 / size);
  const h = (x: number) => (x * size / 0.16).toFixed(7);
  return {
    color, roughness: 0.62, through: color.map((c, i) => c * [0.3, 0.17, 0.1][i]!) as V3, declare: RAISED,
    surface: /* glsl */ `{
    vec4 mass = ownNoise(${s(3)}), mid = ownNoise(${s(12)}), pore = ownNoise(${s(34)});
    albedo *= (.95 + .1*mass.r)*(.95 + .1*mid.b)*(.95 + .1*pore.b);
    float dip = smoothstep(.0, .5, -vBake.y), edge = smoothstep(.1, .6, vBake.y);
    albedo *= mix(vec3(1.), vec3(.93, .83, .77), dip*.55);
    albedo = mix(albedo, albedo*vec3(1.06, 1.05, 1.02) + .012, edge*.6);
    albedo *= mix(vec3(.74, .59, .51), vec3(1.), vBake.x);
    open = mix(.55, 1., vBake.x);
    rough += .1*(mid.g - .5);
    n = ownBump(ownBump(n, ${s(12)}, ${h(0.00022)}), ${s(34)}, ${h(0.0001)});
    ${BOUNCE}
  }`,
  };
};

/** 一绺绺的头发：vUvs.x 绕着这一绺走，vUvs.y 顺着发丝走。size 是头有多大 */
export const locks = (color: V3, size: number): Look => ({
  color, roughness: 0.72, declare: RAISED,
  surface: /* glsl */ `{
    vec2 q = vec2(vUvs.x, vUvs.y);
    vec4 broad = texture2D(uNoise, vec2(q.x*1.6, q.y*.05)), fine = texture2D(uNoise, vec2(q.x*9., q.y*.16 + .3)), dust = ownNoise(${f(26 * 0.16 / size)});
    float strand = broad.g*.4 + fine.b*.6;
    albedo *= .82 + .36*strand;
    float lit = smoothstep(.45, .7, broad.b*.4 + fine.g*.6)*smoothstep(-.2, .8, vBake.y);
    albedo = mix(albedo, albedo*1.35 + ${v([0.012, 0.009, 0.007])}, .3*lit);
    albedo = mix(albedo, albedo*1.25 + .004, smoothstep(.5, .75, dust.g)*.25);
    albedo *= .88 + .24*fract(vBake.z);
    albedo *= mix(vec3(.2, .17, .17), vec3(1.), smoothstep(0., 1., vBake.x));
    open = mix(.25, 1., vBake.x);
    rough += .15*(fine.g - .5);
    n = raised(n, (broad.g*.0006 + fine.b*.00035)*${f(size / 0.16)}*vUnit);
    ${BOUNCE}
  }`,
});

/**
 * 大缕的头发：远看一整块带一道连续的亮带，近看表面是顺着走向的细丝槽。aBake 是缝里多暗、走到几成、这一缕抽的数。
 * grey 是白头发占几成，两鬓先白。
 */
export const strands = (color: V3, size: number, grey = 0): Look => ({
  color, roughness: 0.36, gloss: 0.12 + 0.17 * Math.min(1, Math.max(...color) * 3 + grey), declare: 'float hairOf(float x){ return fract(sin(x*78.233 + 3.1)*43758.5453); } float silk(float x){ float f = fract(x); return mix(hairOf(floor(x)), hairOf(floor(x) + 1.), f*f*(3. - 2.*f)); }',
  surface: /* glsl */ `{
    float who = vBake.z*31., wave = texture2D(uNoise, vec2(who*.137, vUvs.y*.22)).g - .5;
    // 粗槽把一缕分成三四股，细槽是发丝
    float x = vUvs.x*34. + wave*2.2, r = silk(x + floor(who)*17.), r2 = .6*silk(x*1.9 + 5.3) + .4*silk(x*.45 + 9.7), show = fadeDetail(vec2(x));
    float y = vUvs.x*4.3 + wave*1.1 + who, ndv = max(dot(n, normalize(cameraPosition - vWorld)), 0.), ply = .5 + .5*cos(y*6.2832), top = smoothstep(.3, .8, vBake.x);
    float close = fadeDetail(vec2(vUvs.x*7.));                        // 远了槽和丝都化开，只剩大块明暗，不闪
    ply = mix(.6, ply, close); top *= close;
    vec4 broad = texture2D(uNoise, vec2(who*.071 + vUvs.x*.08, vUvs.y*.09));
    albedo = albedo*1.3 + .004;                                     // 头发会透一点光，照颜色本身算会死黑
    albedo *= (.7 + .6*mix(.5, r, show))*(.84 + .32*broad.r)*(.86 + .28*vBake.z)*mix(.86, 1.04, ply);
    ${grey > 0 ? /* glsl */ `float side = smoothstep(.2, .9, abs(vOwnN.x)), much = ${f(grey)}*(.7 + .45*side) + .35*(vBake.z - .5) + .5*(broad.g - .5), white = mix(clamp(much, 0., 1.), smoothstep(-.32, .32, much - r2), .38*show);
    albedo = mix(albedo, vec3(.25, .243, .23)*(.94 + .1*r)*mix(.9, 1.03, ply), white);` : ''}
    albedo *= mix(vec3(.13, .11, .11), vec3(1.), vBake.x);
    open = mix(.15, 1., vBake.x*vBake.x);
    n = leaned(n, vOwn, normalize(vSide)*top*(.05*sin(fract(x)*6.2832)*show + .15*sin(y*6.2832)));
    // 每根发丝是个小圆柱，光顺着它拉成一条：一圈头发连起来就是那道亮带
    n = grooved(n, vOwn, normalize(vSide), .8*top, .05*(r - .5)*show);
    rough += .3*(r - .5)*show + .25*(1. - top); rough = mix(.62, rough, close);
    // 背光那边也看得出一缕缕：天光顺着缕面滑过去的一层柔亮
    glow += (uHorizon + uZenith)*(.035 + albedo)*(.42 + .5*pow(1. - ndv, 3.))*(.55 + .3*ply + .3*r*show)*smoothstep(-.7, .6, n.y)*open;
    ${BOUNCE}
  }`.split('vBake.x').join('clamp(vBake.x, 0., 1.)'), // 细缕的边上插值会越界，不夹住远看有白点
});
/** 旧皮鞋：vUvs.x 是离地多高（1 大约是鞋帮），鞋底和沿条颜色浅一点 */
export const leather = (color: V3, sole: number): Look => ({
  color, roughness: 0.55, declare: RAISED,
  surface: /* glsl */ `{
    vec4 mass = ownNoise(5.), mid = ownNoise(19.), grain = ownNoise(60.), cut = texture2D(uNoise, vec2(dot(vOwn, vec3(9., 3., 2.)), dot(vOwn, vec3(-1., 2., 1.))*1.2));
    float line = 1. - smoothstep(.0004, .0011, abs(vBake.z));
    float under = 1. - smoothstep(${f(sole)} - .012, ${f(sole)} + .012, vUvs.x);
    albedo *= (.8 + .4*mass.r)*(.84 + .32*grain.b);
    albedo = mix(albedo, albedo*.85 + ${v([0.022, 0.015, 0.01])}, under);
    float edge = smoothstep(.06, .55, vBake.y), dip = smoothstep(.03, .5, -vBake.y);
    float rub = edge*(.4 + .7*mid.g) + .5*smoothstep(.6, .74, mid.b*.5 + grain.g*.5) + .12*smoothstep(.68, .76, cut.b);
    albedo = mix(albedo, albedo*1.45 + ${v([0.055, 0.037, 0.023])}, clamp(rub, 0., 1.)*.55);
    albedo *= (1. - .4*dip)*(1. - .5*line)*mix(vec3(.28, .24, .24), vec3(1.), vBake.x);
    albedo = mix(albedo, ${v([0.12, 0.095, 0.07])}, .3*smoothstep(.35, .0, vUvs.x)*mid.r);
    open = mix(.35, 1., vBake.x);
    rough += .2*(mid.g - .5) + .22*under + .12*edge;
    n = ownBump(ownBump(n, 19., .00045), 60., .00018);
    n = raised(n, smoothstep(0., .0016, abs(vBake.z))*.0007*vUnit);
    ${BOUNCE}
  }`,
});

/** 角质、木头的小扣子 */
export const horn = (color: V3): Look => ({color, roughness: 0.5, surface: 'albedo *= .75 + .5*ownNoise(40.).g;'});
/** 眼睛：一颗黑亮的珠子，左上角映着一扇窗 */
export const bead = (color: V3 = hex('#1d1512')): Look => ({
  color, roughness: 0.2,
  surface: `{
    vec3 view = normalize(cameraPosition - vWorld), r = reflect(-view, n), side = normalize(cross(vec3(0., 1., 0.), view));
    float rim = 1. - max(dot(n, view), 0.);
    albedo += vec3(.05, .034, .026)*rim*rim;
    glow += vec3(.42, .43, .46)*smoothstep(.9, .97, dot(r, normalize(view + vec3(0., .75, 0.) - side*.6)));
  }`,
});
export const eyebrow = (color: V3, size: number): Look => ({
  color, roughness: 0.75, declare: RAISED,
  surface: `{ vec4 hair = texture2D(uNoise, vec2(vUvs.y*1.6, vUvs.x*.3)); albedo *= .72 + .56*hair.b; albedo = mix(albedo, albedo*1.5 + .01, .4*smoothstep(.45, .7, hair.g)); n = raised(n, hair.b*.0004*${f(size / 0.16)}*vUnit); }`,
});

/** 帽子：钢盔是哑光漆，安全帽是亮一点的塑料，草帽一圈圈编的，鸭舌帽是呢子 */
export const hatted = (kind: Hat, color: V3): Look => {
  if (kind === 'cap') return felt({color, worn: 0.4, fuzz: 0.15});
  if (kind === 'straw') return {color, roughness: 0.85, thin: true, surface: '{ float r = length(vOwn.xz)*620., a = atan(vOwn.z, vOwn.x)*90.; float show = fadeDetail(vec2(r/6.28, a/6.28)); albedo *= mix(1., (.78 + .3*sin(r))*(.88 + .16*sin(a + floor(r/6.2832)*3.1416)), show)*(.82 + .36*ownNoise(3.).r); n = ownBump(n, 9., .0008); }'};
  return {color, roughness: kind === 'helmet' ? 0.7 : 0.38, thin: true, surface: 'albedo *= .86 + .26*ownNoise(3.).r; albedo = mix(albedo, albedo*1.35, .5*smoothstep(.55, .75, ownNoise(9.).g)); rough += .12*ownNoise(5.).b;'};
};

/** 搪胶公仔：全身同一种光滑的软胶，没有布纹和发丝，只在缝里暗一点 */
export const vinyl = (color: V3, baked = true): Look => ({color, roughness: 0.36, thin: true, surface: `${baked ? 'albedo *= mix(vec3(.7, .64, .62), vec3(1.), vBake.x);' : ''} albedo *= .97 + .06*ownNoise(3.).r; rough += .08*ownNoise(6.).g;`});

/** 远处的人整个只用一种材质：颜色写在顶点上（aTint），细绒、针脚都看不见了，只留沟里的暗、轮廓的亮 */
export const plain = (): Look => ({
  color: [1, 1, 1], roughness: 0.9,
  surface: /* glsl */ `{
    float hard = 1. - smoothstep(.3, .6, vTint.a);
    albedo *= .93 + .14*ownNoise(2.6).r;
    float rim = 1. - max(dot(n, normalize(cameraPosition - vWorld)), 0.);
    albedo *= 1. + .4*rim*rim*rim*(1. - hard);
    albedo *= mix(vec3(.6, .55, .54), vec3(1.), vBake.x);
    open = mix(.5, 1., vBake.x);
    ${BOUNCE}
  }`,
});
