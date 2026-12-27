/**
 * 现成材质，展开进 createSolids 就能用，也是自己写材质的底子：
 *
 *   createSolids(stage, {geometry, ...paper()});
 *   createSolids(stage, {geometry, ...wood({color: hex('#5a3420'), scale: 0.1})});       // 东西有 10 个单位大，花纹就要疏 10 倍
 *   const base = clay();                                                                 // 在现成的上面再加自己的几行
 *   createSolids(stage, {geometry, ...base, surface: base.surface + 'albedo *= vLocal.y > 0. ? vec3(1.) : vec3(.8, .3, .2);'});
 *
 * 花纹粘在东西自己身上，转、动、放在缩放的 Group 里都不会滑。每个实例错开取花纹，成排的不会一模一样。
 * scale 按“东西大约 1 个单位大”定的 1，越大越密。颜色都是线性值。
 * 毛毡直接用 velvet（scale 给 3 左右，颗粒细一些）。
 */
import {hex, type V3} from './maths';

type Choice = {color?: V3; scale?: number};
/** 纹路顺着东西自己的哪个轴走 */
type Grain = Choice & {along?: 'x' | 'y' | 'z'};
const float = (x: number) => x.toFixed(4);
const lengthwise = {x: 'xyz', y: 'yzx', z: 'zxy'};

/** 纸、卡片、薄布。做成一张时加 thin: true，背光会透；做成一摞就不要加 */
export const paper = ({color = hex('#efe8da'), scale = 1}: Choice = {}) => ({
  color, roughness: 0.95, through: color.map(c => c * 0.4) as V3, deep: 0.04 / scale,
  surface: /* glsl */ `{
    vec4 pulp = ownNoise(${float(2.2 * scale)}), hair = ownNoise(${float(9 * scale)});
    albedo *= .9 + .1*pulp.r + .1*(hair.b - .5);
    through *= .7 + .6*pulp.g;                                       // 迎着光能看见纸浆厚薄不匀
    n = ownBump(n, ${float(7 * scale)}, ${float(0.0008 / scale)});
  }`,
});

/** 黏土、素陶、石膏。最不挑光，拿不准时先用它 */
export const clay = ({color = hex('#b5654a'), scale = 1}: Choice = {}) => ({
  color, roughness: 0.85,
  surface: /* glsl */ `{
    vec4 hand = ownNoise(${float(0.7 * scale)}), grit = ownNoise(${float(8 * scale)});
    albedo *= .78 + .4*hand.r;
    albedo *= 1. - .35*smoothstep(.6, .8, grit.b)*hand.g*2.;                  // 烧出来的小黑点
    rough -= .2*smoothstep(.45, .75, hand.g);                        // 手摸得多的地方亮一点
    n = ownBump(ownBump(n, ${float(0.9 * scale)}, ${float(0.012 / scale)}), ${float(5 * scale)}, ${float(0.0015 / scale)});
  }`,
});

/** 木头：年轮、棕眼，纹路顺着 along */
export const wood = ({color = hex('#9a6238'), scale = 1, along = 'x'}: Grain = {}) => ({
  color, roughness: 0.55,
  surface: /* glsl */ `{
    vec3 q = vOwn.${lengthwise[along]}*${float(scale)} + vPick.xyz*7., m = normalize(vOwnN.${lengthwise[along]});
    vec4 sway = noiseOn(q*vec3(.05, .12, .12), m);
    vec3 bent = q + vec3(0., sway.a - .5, sway.r - .5)*.5;
    float ring = length(bent.yz - vPick.yz*7. - vec2(.2, -1.3))*11.;
    float late = smoothstep(.15, .85, fract(ring))*(1. - smoothstep(.88, 1., fract(ring)));   // 一圈里慢慢变深，再一下变浅
    float hair = noiseOn(q*vec3(.25, 5., 5.), m).b;
    float show = fadeDetail(vec2(ring));
    albedo *= mix(1., mix(1.2, .68, late), show)*(.75 + .5*hair);
    albedo = mix(albedo, albedo*vec3(1., .8, .62), mix(.5, late, show)*.5);
    rough += .15*(hair - .5) - .1*late*show;
    n = bumped(n, q*vec3(.25, 5., 5.), ${float(0.003 / scale)}*vUnit, m);
  }`,
});

/** 漆面、上釉的瓷、亮塑料：底色深，上面一层清漆接住光。要有东西可照，天光别全黑 */
export const lacquer = ({color = hex('#a3121a'), scale = 1}: Choice = {}) => ({
  color, roughness: 0.13,
  surface: /* glsl */ `{
    albedo *= .85 + .3*ownNoise(${float(0.6 * scale)}).a;
    rough += .1*smoothstep(.55, .8, ownNoise(${float(1.7 * scale)}).g);   // 几处擦不掉的雾
    n = ownBump(n, ${float(0.5 * scale)}, ${float(0.006 / scale)});
  }`,
});

/** 拉丝金属：高光被丝纹拉成一条。纹路顺着 along */
export const brushed = ({color = hex('#d9c08c'), scale = 1, along = 'x'}: Grain = {}) => ({
  color, roughness: 0.38, metal: 0.8,
  surface: /* glsl */ `{
    vec3 q = vOwn.${lengthwise[along]}*vec3(.1, 9., 9.)*${float(scale)} + vPick.xyz*7., m = normalize(vOwnN.${lengthwise[along]});
    vec4 line = noiseOn(q, m);
    albedo *= .8 + .4*line.b;
    rough += .22*(line.g - .5);
    n = bumped(n, q, ${float(0.0015 / scale)}*vUnit, m);
  }`,
});

/** 石头：大块深浅、细颗粒、浅色的脉 */
export const stone = ({color = hex('#8a857c'), scale = 1}: Choice = {}) => ({
  color, roughness: 0.82,
  surface: /* glsl */ `{
    vec4 mass = ownNoise(${float(0.5 * scale)}), grit = ownNoise(${float(4 * scale)});
    float vein = 1. - smoothstep(.0, .035, abs(mass.a - .5 + (grit.r - .5)*.06));
    albedo *= .55 + .7*mass.r + .7*(grit.b - .5);
    albedo = mix(albedo, uColor*1.7, vein*.45);
    rough -= .25*vein;
    n = ownBump(ownBump(n, ${float(0.8 * scale)}, ${float(0.035 / scale)}), ${float(4 * scale)}, ${float(0.006 / scale)});
  }`,
});

/** 绒布、苔藓、远看的草：边缘比中间亮，这是和黏土最大的区别。近看的草要用一根根的实例 */
export const velvet = ({color = hex('#3c5a34'), scale = 1}: Choice = {}) => ({
  color, roughness: 1,
  surface: /* glsl */ `{
    vec4 nap = ownNoise(${float(1.1 * scale)}), pile = ownNoise(${float(11 * scale)});
    n = ownBump(ownBump(n, ${float(1.6 * scale)}, ${float(0.05 / scale)}), ${float(11 * scale)}, ${float(0.012 / scale)});
    float edge = 1. - max(dot(n, normalize(cameraPosition - vWorld)), 0.);
    albedo *= (.45 + .5*nap.r + .6*(pile.b - .3))*(.7 + 2.2*edge*edge);
  }`,
});

/** 磨砂玻璃、冰、蜡、玉：光钻进去再散出来。要放在背光或侧光里。全透明的珠子不用它，用 cinema 的 lens */
export const frost = ({color = hex('#9cc9d6'), scale = 1}: Choice = {}) => ({
  color: color.map(c => c * 0.45) as V3, roughness: 0.24, through: color.map(c => c * 0.6) as V3, deep: 0.35 / scale,
  surface: /* glsl */ `{
    vec4 cloud = ownNoise(${float(0.8 * scale)}), crack = ownNoise(${float(0.35 * scale)});
    float line = 1. - smoothstep(.0, .012, abs(crack.g - .5));       // 里面的裂纹
    through *= .6 + .8*cloud.r;
    albedo += uColor*(.5*line + .5*smoothstep(.5, .8, cloud.g));
    rough += .3*smoothstep(.5, .75, cloud.g);
    n = ownBump(n, ${float(1.4 * scale)}, ${float(0.005 / scale)});
  }`,
});

/** 织物和编织：经纬一上一下。scale 1 是一眼看得清的粗布、藤编，2 到 4 是桌布、书皮。平放和立着的面都对 */
export const woven = ({color = hex('#8d7a5c'), scale = 1}: Choice = {}) => ({
  color, roughness: 0.9,
  surface: /* glsl */ `{
    vec3 m = abs(normalize(vOwnN));
    vec2 q = (m.y > m.x && m.y > m.z ? vOwn.xz : m.x > m.z ? vOwn.zy : vOwn.xy)*${float(28 * scale)};
    vec2 cell = floor(q), f = fract(q) - .5;
    float over = mod(cell.x + cell.y, 2.);                            // 这一格是横线在上还是竖线在上
    float round = cos(3.1416*(over > .5 ? f.y : f.x)), dip = cos(3.1416*(over > .5 ? f.x : f.y));
    float show = fadeDetail(q);
    vec4 fuzz = ownNoise(${float(3 * scale)});
    albedo *= mix(1., (.35 + .75*max(round, 0.))*(.75 + .35*max(dip, 0.))*(over > .5 ? 1.12 : .9), show)*(.8 + .4*fuzz.r);
    n = ownBump(n, ${float(9 * scale)}, ${float(0.0012 / scale)});
  }`,
});

/** 砖墙：错缝、灰缝凹进去、每块深浅不一。按面朝前（xy）铺，一块长约 0.36 个单位 */
export const brick = ({color = hex('#8a4332'), scale = 1}: Choice = {}) => ({
  color, roughness: 0.9,
  surface: /* glsl */ `{
    vec2 q = vec2(abs(vOwnN.z) > abs(vOwnN.x) ? vOwn.x : vOwn.z, vOwn.y)*vec2(${float(2.8 * scale)}, ${float(6.5 * scale)});
    q.x += .5*mod(floor(q.y), 2.);
    vec2 cell = floor(q), f = fract(q), e = min(f, 1. - f)*vec2(${float(1 / 2.8)}, ${float(1 / 6.5)});
    float gap = 1. - smoothstep(.006, .014, min(e.x, e.y));
    float own = fract(sin(dot(cell, vec2(12.9898, 78.233)))*43758.5453);
    vec4 grit = ownNoise(${float(5 * scale)});
    albedo *= (.65 + .7*own)*(.8 + .45*grit.b);
    albedo = mix(albedo, vec3(.22, .2, .17)*(.8 + .4*grit.r), gap*fadeDetail(q));
    n = ownBump(n, ${float(3 * scale)}, ${float(0.012 / scale)}*(1. - .6*gap));
  }`,
});

/** 铸的、锻的金属：金、铜、黄铜、铁。表面有细坑，磨得到的地方亮。要有东西可照：灯，或别太黑的天光 */
export const cast = ({color = hex('#e3b35a'), scale = 1}: Choice = {}) => ({
  color, roughness: 0.3, metal: 1,
  surface: /* glsl */ `{
    vec4 pour = ownNoise(${float(1.3 * scale)}), pit = ownNoise(${float(7 * scale)});
    albedo *= .82 + .3*pour.r - .3*smoothstep(.62, .8, pit.b);
    rough += .3*(pit.g - .5) - .1*smoothstep(.5, .75, pour.g);
    n = ownBump(ownBump(n, ${float(1.3 * scale)}, ${float(0.008 / scale)}), ${float(7 * scale)}, ${float(0.0015 / scale)});
  }`,
});
