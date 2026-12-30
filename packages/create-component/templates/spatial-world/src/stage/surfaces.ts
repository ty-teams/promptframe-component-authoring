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
 * 旧东西：brushed、cast 加 old（0 到 1），反光一块亮一块乌，带划痕；船壳、油罐、集装箱、桥这类室外的漆钢板用 weathered，样子看 samples/freighter.ts。
 */
import {hex, type V3} from './maths';

type Choice = {color?: V3; scale?: number};
/** 纹路顺着东西自己的哪个轴走 */
type Grain = Choice & {along?: 'x' | 'y' | 'z'};
const float = (x: number) => x.toFixed(4);
const lengthwise = {x: 'xyz', y: 'yzx', z: 'zxy'};
/** 用久了的金属：氧化的地方发乌，摸得多的地方还亮，上面有几道细划痕。反光粗细不一，才不像刚出厂 */
const used = (old: number, scale: number) => old > 0 ? /* glsl */ `
    { vec4 film = ownNoise(${float(0.9 * scale)}), spot = ownNoise(${float(4.5 * scale)});
      float dull = smoothstep(.36, .7, film.g*.65 + spot.g*.35), brown = smoothstep(.56, .8, film.a*.5 + spot.b*.5);
      vec3 q = vOwn*mat3(.8, .6, 0., -.6, .8, 0., 0., 0., 1.);
      float cut = smoothstep(.7, .78, noiseOn(q*vec3(.5, 13., 13.)*${float(scale)} + vApart.xyz*3., normalize(vOwnN)).b)*(1. - .6*dull);
      albedo *= 1. - ${float(0.42 * old)}*dull; albedo = mix(albedo, albedo*vec3(.72, .52, .36), ${float(0.8 * old)}*brown);
      rough += ${float(old)}*(.34*dull + .2*brown - .07 - .12*cut); }` : '';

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
    vec3 q = vOwn.${lengthwise[along]}*${float(scale)} + vApart.xyz*7., m = normalize(vOwnN.${lengthwise[along]});
    vec4 sway = noiseOn(q*vec3(.05, .12, .12), m);
    vec3 bent = q + vec3(0., sway.a - .5, sway.r - .5)*.5;
    float ring = length(bent.yz - vApart.yz*7. - vec2(.2, -1.3))*11.;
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

/**
 * 拉丝金属：高光被丝纹拉成一条。纹路顺着 along。
 * along: 'round' 是绕着自己的 y 一圈圈的细纹：不锈钢餐盘、锅、表盘、碟片。高光铺成一把扇子，跟着镜头和灯转，一眼就是金属，不像玻璃
 */
export const brushed = ({color = hex('#d9c08c'), scale = 1, along = 'x', old = 0}: Choice & {along?: 'x' | 'y' | 'z' | 'round'; old?: number} = {}) => along === 'round' ? {
  color, roughness: 0.27, metal: 1,
  surface: /* glsl */ `{
    float r = max(length(vOwn.xz), 1e-4); vec2 d = vOwn.xz/r; bool flat_ = abs(normalize(vOwnN).y) > .5;
    float ring = (flat_ ? r : vOwn.y)*${float(7 * scale)};
    vec4 line = texture2D(uNoise, vec2(ring, .31 + vApart.x) + d*.05), soft = texture2D(uNoise, vec2(ring*.13, .77 + vApart.y) + d*.03);
    albedo *= .84 + .3*line.b;
    rough += .16*(line.g - .5) + .12*(soft.g - .5);
    n = grooved(n, vOwn, flat_ ? vec3(d.x, 0., d.y) : vec3(0., 1., 0.), .4, .28*(line.g - .5) + .26*(line.b - .5));
    vec3 o = reflect(normalize(vWorld - cameraPosition), n); float side = length(o.xz);                    // 四周总有明有暗：墙、柜子、人。金属照得出来，玻璃和塑料照不出
    float dark = smoothstep(.3, .7, textureLod(uNoise, vec2(atan(o.x, o.z + 1e-5)*.15915*2., .43 + vApart.z), 4.).g);
    albedo *= mix(.72, mix(.3, 1., dark), smoothstep(.08, .5, side));${used(old, scale)}
  }`,
} : {
  color, roughness: 0.38, metal: 0.8,
  surface: /* glsl */ `{
    vec3 q = vOwn.${lengthwise[along]}*vec3(.1, 9., 9.)*${float(scale)} + vApart.xyz*7., m = normalize(vOwnN.${lengthwise[along]});
    vec4 line = noiseOn(q, m);
    albedo *= .8 + .4*line.b;
    rough += .22*(line.g - .5);
    n = bumped(n, q, ${float(0.0015 / scale)}*vUnit, m);${used(old, scale)}
  }`,
};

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

/** 棉布的经纬：一上一下，凑近才看得见，远了化成一片匀净的颜色，带竹节和洗出来的深浅。p 是在布上的位置，米；cloud 是大片的深浅，0 到 1。布会动、会卷，自己带了布面坐标时直接用它 */
export const WEAVE = /* glsl */ `
  vec3 weave(vec3 c, vec2 p, float cloud){ vec2 q = p*1500.; float show = fadeDetail(q); vec2 cell = floor(q), f = fract(q) - .5; float over = mod(cell.x + cell.y, 2.), hill = cos(3.1416*(over > .5 ? f.y : f.x))*(.7 + .3*cos(3.1416*(over > .5 ? f.x : f.y)));
    vec4 slub = texture2D(uNoise, vec2(p.x*1.7, p.y*46.)), drift = texture2D(uNoise, vec2(p.x*41., p.y*2.1));
    return c*mix(1., .58 + .58*hill, show*.8)*(.93 + .1*slub.g + .08*(drift.g - .5))*(.95 + .1*cloud); }`;
/** 洗过的棉布：衣服、被单、窗帘。scale 是一个单位当几米，人按 1 个单位搭就写 1.7。颜色照亮的写，太阳底下才干净；做成一张时加 thin: true */
export const cotton = ({color = hex('#98b8d6'), scale = 1}: Choice = {}) => ({
  color, roughness: 0.95, gloss: 0, declare: WEAVE,
  surface: /* glsl */ `{
    vec3 m = abs(normalize(vOwnN));
    vec2 p = (m.y > m.x && m.y > m.z ? vOwn.xz : m.x > m.z ? vOwn.zy : vOwn.xy)*${float(scale)};
    albedo = weave(albedo, p, texture2D(uNoise, p*vec2(1.1, .8)).g);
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
    float own = dice(cell).x;
    vec4 grit = ownNoise(${float(5 * scale)});
    albedo *= (.65 + .7*own)*(.8 + .45*grit.b);
    albedo = mix(albedo, vec3(.22, .2, .17)*(.8 + .4*grit.r), gap*fadeDetail(q));
    n = ownBump(n, ${float(3 * scale)}, ${float(0.012 / scale)}*(1. - .6*gap));
  }`,
});

/** 铸的、锻的金属：金、铜、黄铜、铁。表面有细坑，磨得到的地方亮。要有东西可照：灯，或别太黑的天光 */
export const cast = ({color = hex('#e3b35a'), scale = 1, old = 0}: Choice & {old?: number} = {}) => ({
  color, roughness: 0.3, metal: 1,
  surface: /* glsl */ `{
    vec4 pour = ownNoise(${float(1.3 * scale)}), pit = ownNoise(${float(7 * scale)});
    albedo *= .82 + .3*pour.r - .3*smoothstep(.62, .8, pit.b);
    rough += .3*(pit.g - .5) - .1*smoothstep(.5, .75, pour.g);
    n = ownBump(ownBump(n, ${float(1.3 * scale)}, ${float(0.008 / scale)}), ${float(7 * scale)}, ${float(0.0015 / scale)});${used(old, scale)}
  }`,
});

/**
 * 室外用了多年的漆钢板：船壳、油罐、集装箱、桥、起重机。每块板深浅不一，中间微微鼓凹，漆晒得发白、从缝边开始掉，锈水顺着往下流。
 *
 *   createSolids(stage, {geometry: hull, ...weathered({color: hex('#2c3a42'), plate: [6, 1.6], rivet: .05, water: {paint: hex('#7a2417'), top: 1.2}})});
 *   shop.build({surface: weathered({plate: [2, 1]}).surface});      // 接在 workshop 拼的东西上：颜色用零件自己的，锈水照流
 *
 *   plate  一块板多长、多高，和东西同一个单位（真船壳约 6 米乘 1.6 米）。所有花纹的大小都跟着它的高走
 *   wear   掉漆，rust 锈水，都是 0 到 1；rivet 铆钉头多大，不写没有（焊的）
 *   wet    整个淋湿多少：湿的地方颜色深、反光亮，平着的面积水
 *   water  泡在水里的那一圈，高度都按东西自己的 y：at 水面在哪，paint 和 top 是水线漆的颜色、刷到水面以上多高，high 是浪打湿到多高
 *
 * 东西自己的 y 要朝上，锈水才往下流；平着的面不流，只积锈。让主光斜着擦过去，板子的鼓凹和铆钉才看得见，正着打会平。
 */
export const weathered = ({color = hex('#3a464c'), plate: [long, tall] = [6, 1.6], wear = 0.5, rust = 0.5, wet = 0, rivet = 0, water}: {
  color?: V3; plate?: [number, number]; wear?: number; rust?: number; wet?: number; rivet?: number;
  water?: {at?: number; paint?: V3; top?: number; high?: number};
} = {}) => {
  const f = (x: number) => float(x * tall);
  const s = (x: number) => (x / tall).toFixed(5);
  const {at = 0, paint, top = tall * 0.7, high = tall * 0.8} = water ?? {};
  return {
    color, roughness: 0.46,
    surface: /* glsl */ `{
    vec3 m = normalize(vOwnN), am = abs(m);
    bool level = am.y > .72, ahead = am.x > am.z;
    float wall = 1. - smoothstep(.6, .85, am.y), foot = max(length(dFdx(vOwn)), length(dFdy(vOwn)));   // foot：一个像素盖住多少
    vec2 q = level ? vOwn.zx : vec2(ahead ? vOwn.z : vOwn.x, vOwn.y);
    vec4 broad = ownNoise(${s(0.11)}), mid = ownNoise(${s(0.55)}), fine = ownNoise(${s(2.6)}), grit = ownNoise(${s(11)});
    vec3 up; vec4 close = finer(vOwn*${s(9)} + vApart.xyz*3., m, 2, up);                              // 细孔、细划痕，贴近了才看得见；锈边和掉漆的断口也跟着细下去
    grit += close.abba*vec4(.20, .16, .36, 0.); fine += close.abba*vec4(.14, .11, .25, 0.);
    albedo *= 1. + .1*close.a; rough += .08*close.a; n = leaned(n, vOwn, up*.03*vUnit);

    // ---- 一块块板：各自深浅，缝里暗，缝上一线亮，中间微微鼓凹
    float row = floor(q.y/${f(1)}), cx = q.x/${float(long)} + .5*mod(row, 2.) + .17*row;
    vec4 wash = noiseOn(vec3(vOwn.x, vOwn.y*.05, vOwn.z)*${s(1.1)} + vApart.xyz*7. + vec3(.37, 0., .61)*row, m);   // 雨水冲出来的竖道。每一排板各有各的，从上拖到底就成了瓦楞板
    vec2 in_ = vec2(fract(cx), fract(q.y/${f(1)})), edge = (.5 - abs(in_ - .5))*vec2(${float(long)}, ${f(1)});
    vec3 own = dice(vec2(floor(cx), row));
    float line = ${f(0.011)}, thin = line/(line + foot*.6), gap = min(edge.x, edge.y);
    float seam = (1. - smoothstep(line, line + foot, gap))*thin, lip = (1. - smoothstep(line, line + foot, abs(in_.y*${f(1)} - 3.*line)))*thin;
    ${paint ? `albedo = mix(albedo, vec3(${paint.map(x => x.toFixed(4)).join(', ')}), 1. - smoothstep(-.5, .5, (vOwn.y - ${float(at + top)})/max(foot, ${f(0.004)})));` : ''}
    albedo *= (.86 + .28*own.x)*(.72 + .5*broad.r)*(.88 + .24*grit.b)*(1. - .5*seam + .15*lip);
    float pale = smoothstep(.36, .74, broad.g*.55 + mid.a*.45);                                       // 晒得发白、起粉
    albedo = mix(albedo, vec3(dot(albedo, vec3(.3333)))*1.2 + .01, .36*pale);
    rough += .16*(own.y - .5) + .2*(mid.g - .5) + .1*pale;
    float drain = smoothstep(-.2, 1., in_.y + 1.2*(mid.r - .5));                                       // 从板缝底下起头，越往下越淡，长短不一
    albedo *= 1. - .34*wall*drain*smoothstep(.52, .78, wash.g)*smoothstep(.36, .68, broad.a);
    albedo = mix(albedo, vec3(.3, .31, .3), .1*wall*smoothstep(.6, .85, wash.b)*smoothstep(.65, .35, broad.a));
    float near = 1. - smoothstep(.35, .8, foot/${f(0.3)});
    vec2 lean = near*vec2(.02*(.12 + own.z*own.z)*cos(q.x*${s(10.8)} + 4.*broad.g) + .012*(own.x - .5), .018*cos(in_.y*6.2832) + .014*(own.y - .5));
    ${rivet > 0 ? /* glsl */ `{ // 铆钉：沿着四边各一排
      float clear = 1. - smoothstep(.25, .7, foot/${float(rivet)});
      vec2 side = vec2(in_.x < .5 ? 1. : -1., in_.y < .5 ? 1. : -1.);
      vec2 a = vec2((fract(q.x/${float(rivet * 3.4)}) - .5)*${float(rivet * 3.4)}, (edge.y - ${float(rivet * 1.1)})*side.y), b = vec2((edge.x - ${float(rivet * 1.1)})*side.x, (fract(q.y/${float(rivet * 3.4)}) - .5)*${float(rivet * 3.4)});
      vec2 d = (dot(a, a) < dot(b, b) ? a : b)/${float(rivet * 0.5)}; float r = length(d);
      lean -= clear*d*.75*(1. - smoothstep(.85, 1.05, r));
      albedo *= 1. - clear*.4*smoothstep(.8, 1.05, r)*(1. - smoothstep(1.1, 1.7, r));
    }` : ''}
    n = leaned(n, vOwn, level ? vec3(lean.y, 0., lean.x) : ahead ? vec3(0., lean.y, lean.x) : vec3(lean, 0.));

    // ---- 锈穿的点和往下流的锈水。稀稀拉拉几处大的在板缝上，小的哪儿都有；每样往上看四格
    float sore = 0., weep = 0.;
    for (int k = 0; k < 8; k++) {
      bool big = k < 4;
      vec2 grid = big ? vec2(${f(0.85)}, ${f(2)}) : vec2(${f(0.27)}, ${f(0.62)}), g = floor(q/grid);
      g.y += float(k%4);
      vec3 r = dice(vec3(g, big ? 3. : 5.));
      float crowd = dice(vec3(floor(g/vec2(big ? 5. : 9., 3.)), 9.)).x;                                  // 锈是一片一片的：有的地方很密，有的地方干干净净
      if (r.z > ${float(1.1 * rust)}*(.08 + crowd*crowd)) continue;
      vec2 d = q - (g + vec2(.2 + .6*r.x, big ? 0. : r.y))*grid;
      d.x += (mid.g - .5)*grid.x*.16 + (fine.g - .5)*grid.x*.05;
      float wide = grid.x*(.03 + .09*r.y*r.y), far = grid.y*(.3 + .6*fract(r.z*7.3));
      float run = exp(-pow(d.x/(wide*(1. + .7*max(-d.y, 0.)/far)), 2.))*smoothstep(wide, -wide, d.y)*exp(min(d.y, 0.)/far);
      weep = max(weep, run*(big ? 1. : .62)*wall);
      sore = max(sore, 1. - smoothstep(.6, 2.2, length(d*vec2(1., .8))/wide));
    }

    // ---- 掉漆：先露一圈底漆，再露锈铁，断口有厚度
    float bite = mid.g*.42 + fine.g*.36 + grit.g*.22, lim = .94 - ${float(wear)}*(.32 + .2*(1. - smoothstep(0., ${f(0.08)}, gap)) + .1*broad.b + .34*sore${water ? ` + .05*(1. - smoothstep(0., ${float(high * 1.6)}, vOwn.y - ${float(at)}))` : ''});
    float soft = max(.014, fwidth(bite - lim)*.9);
    float a = clamp((bite - lim + .012 + .05*mid.a*fine.r)/soft, 0., 1.), b = clamp((bite - lim)/soft, 0., 1.);
    float under = a*a*(3. - 2.*a), bare = b*b*(3. - 2.*b), thick = (a*(1. - a) + b*(1. - b))/soft;
    float halo = smoothstep(lim - .13, lim, bite);
    vec3 iron = mix(vec3(.024, .012, .009), vec3(.078, .036, .019), smoothstep(.3, .72, fine.r*.5 + grit.g*.5));
    albedo = mix(albedo, albedo*.55 + vec3(.034, .015, .009), halo*${float(0.75 * rust + 0.1)});
    albedo = mix(albedo, vec3(.105, .043, .030), under*.8);
    albedo = mix(albedo, iron, bare);
    float stain = clamp(weep*(.35 + 1.1*wash.g)*${float(1.7 * rust)}, 0., .88);
    albedo = mix(albedo, mix(vec3(.105, .050, .026), vec3(.042, .019, .012), clamp(weep*1.2 - .2 + .4*(fine.b - .5), 0., 1.)), stain);
    rough = mix(rough, .92, max(bare, stain*.75));
    n = ownBump(ownBump(n, ${s(2.6)}, ${f(0.0008)} + bare*${f(0.0022)} - thick*${f(0.0006)}), ${s(11)}, ${f(0.0003)} + bare*${f(0.0012)} - thick*${f(0.0003)});

    // ---- 湿的地方：颜色深，反光亮
    float soak = ${wet > 0 ? `${float(wet)}*(level ? smoothstep(.42, .56, broad.g*.5 + mid.r*.5 + ${float(0.25 * wet)}) : .55 + .45*smoothstep(.4, .6, wash.r))` : '0.'};
    ${water ? /* glsl */ `if (!level) {
      float rise = (vOwn.y - ${float(at)})/${float(high)} + .35*(broad.a - .5) + .22*(mid.g - .5) + .22*(wash.g - .5);          // 0 是水面，1 是浪打湿到的最高处
      float slime = smoothstep(.62, .05, rise), salt = smoothstep(.95, 1.15, rise)*smoothstep(2.1, 1.2, rise);
      albedo = mix(albedo, vec3(.03, .036, .017)*(.5 + fine.g), slime*.8);
      albedo = mix(albedo, vec3(.34, .35, .34), salt*.13*smoothstep(.3, .8, fine.g*.5 + broad.g*.5));
      soak = max(soak, 1. - smoothstep(.5, 1.05, rise));
    }` : ''}
    albedo *= 1. - .44*soak; rough = mix(rough, .15 + .12*bare, soak*.88);
  }`,
  };
};
