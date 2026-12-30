/**
 * 动物的皮，套在任意模型上：鲸、大象、河马、鱼、海豹。没有毛的皮不像塑料靠四样：大块深浅、龟裂的细纹、湿的地方才亮、身上带着经历过的伤。
 *
 *   createSolids(stage, {geometry, ...hide({color: hex('#27323c'), belly: hex('#a9adaa'), wet: .8, scars: .6, growth: .5})});          // 座头鲸
 *   createSolids(stage, {geometry, ...hide({color: hex('#6f655c'), folds: 1, wet: 0})});                                             // 大象
 *   createModel(stage, asset, {surface: () => hide({scale: .4})});                                                                       // 模型文件也能套
 *
 *   scale   花纹按“身子大约 1 个单位粗”定的 1；东西有 5 个单位粗就写 .2
 *   along   身子顺着自己的哪个轴，伤痕和湿痕跟着它走；肚子朝自己的 -y
 *   folds   龟裂和褶子多深：鲸 .25，大象 1；scars 旧划痕和圆疤；growth 藤壶一丛丛长在哪儿由它自己挑；wet 湿到几成。都是 0 到 1
 */
import type * as THREE from 'three';
import {hex, type V3} from './maths';

const f = (x: number) => x.toFixed(5);
const v = (c: V3) => `vec3(${c.map(f).join()})`;
const swizzle = {x: 'xyz', y: 'yzx', z: 'zxy'};
const HIDE = /* glsl */ `
  /** 离最近和第二近的点多远，两个差不多远的地方就是裂纹；lean 是往哪边走离裂纹越远 */
  vec3 crazed(vec3 p, out vec3 lean){
    vec3 c = floor(p - .5), one = vec3(9., 9., 0.), a = vec3(0.), b = vec3(0.);
    for (int i = 0; i < 8; i++) {
      vec3 g = c + vec3(i & 1, (i >> 1) & 1, i >> 2), h = dice(g), d = p - g - .5 - (h - .5)*.8; float r = dot(d, d);
      if (r < one.x) { one = vec3(r, one.x, h.x); b = a; a = d; } else if (r < one.y) { one.y = r; b = d; }
    }
    one.xy = sqrt(one.xy); lean = b/max(one.y, 1e-3) - a/max(one.x, 1e-3); return one;
  }
  /** 裂纹凹下去的坡：e 离裂纹多远，w 裂纹半宽 */
  float bank(float e, float w){ float t = clamp(e/w, 0., 1.); return 6.*t*(1. - t)/w; }
  /** 摊到最正对的那个面上 */
  vec2 flatOn(vec3 p, vec3 m){ m = abs(m); return m.y > max(m.x, m.z) ? p.xz : m.z > m.x ? p.xy : p.xz*0. + p.yz.yx + 41.; }
  /** 一道划痕：每格最多一条，长短弯度都不同，大体顺着 x */
  float scratch(vec2 p, float many){
    vec2 c = floor(p), q = fract(p) - .5; vec3 r = dice(c); float a = (r.x - .5)*1.9; vec2 d = vec2(cos(a), sin(a));
    q -= (r.yz - .5)*.3; float u = clamp(dot(q, d), -.36*r.y - .1, .36*r.y + .1); q += vec2(-d.y, d.x)*u*u*(r.z*2. - 1.);
    float w = fwidth(p.y); return (1. - smoothstep(.004, .016 + w, length(q - d*u)))*step(1. - many, fract(r.x*7.7 + r.z*3.1));
  }`;

export const hide = ({color = hex('#2b3640'), belly, scale = 1, along = 'x', folds = 0.3, scars = 0.4, growth = 0, wet = 0.5}: {
  color?: V3; /** 肚子那面的颜色，不写就和背上一样 */ belly?: V3; scale?: number; along?: 'x' | 'y' | 'z'; folds?: number; scars?: number; growth?: number; wet?: number;
} = {}) => ({
  color, roughness: 0.78, declare: HIDE,
  surface: /* glsl */ `{
    const float S = ${f(scale)}; float unit_ = vUnit/S;
    vec3 q = vOwn.${swizzle[along]}*S, m = normalize(vOwnN.${swizzle[along]});
    vec4 mass = noiseOn(q*.42 + vApart.xyz*7., m), mid = noiseOn(q*1.7 + 3.1, m), fine = noiseOn(q*9., m);
    // 大块深浅，一层压一层；背深肚浅，交界是碎的
    albedo *= .62 + .5*mass.r + .34*(mid.r - .5);
    albedo = mix(albedo, albedo*vec3(1.12, 1., .86), smoothstep(.45, .7, mass.a));
    ${belly ? `{ float under = smoothstep(.12, -.45, normalize(vOwnN).y + .5*(mid.r - .5) + .35*(mass.g - .5)); albedo = mix(albedo, ${v(belly)}*(.75 + .4*mid.r), under); }` : ''}
    // 细纹：大裂纹里套小裂纹，拉长的方向随处不同
    vec3 bent = q + (vec3(mid.g, mid.a, mid.r) - .5)*.07, coarse = bent*vec3(${f(5 + 4 * folds)}, ${f(9 + 3 * folds)}, ${f(9 + 3 * folds)}), tiny = bent*27. + 7., leanBig, leanTiny, big = crazed(coarse, leanBig), small = crazed(tiny, leanTiny);
    float show = fadeDetail(bent*9.), near = fadeDetail(bent*27.);
    float seam = 1. - smoothstep(0., .16, big.y - big.x), hair = 1. - smoothstep(0., .2, small.y - small.x);
    float deep = ${f(0.28 + 0.4 * folds)}*(.45 + .9*mid.g);
    albedo *= 1. - (.42*seam*show*deep + .3*hair*near*(.3 + .7*deep));
    albedo *= .9 + .2*mix(.5, big.z, show) + .12*(fine.b - .5);
    vec3 cut = vec3(0.);
    ${folds > 0.5 ? /* glsl */ `// 大褶子横着绕身子一圈圈，关节和鼻子上最明显
    { float ring = q.x*7. + 2.6*(mass.g - .5) + .9*(mid.a - .5), r = abs(fract(ring) - .5)*2., fold = pow(r, 5.)*fadeDetail(ring)*smoothstep(.3, .6, mass.b + .15);
      cut.x += -${f(0.9 * folds)}*pow(r, 4.)*sign(fract(ring) - .5)*fadeDetail(ring)*smoothstep(.3, .6, mass.b + .15); albedo *= 1. - .4*fold; }
    { vec4 dust = noiseOn(q*.8 + 11., m); albedo = mix(albedo, vec3(.36, .27, .19)*(.7 + .5*fine.r), .45*smoothstep(.42, .7, dust.g)*(1. - .6*seam)); }` : ''}
    vec2 flat_ = flatOn(q, m);
    ${scars > 0 ? /* glsl */ `{ float old = max(scratch(flat_*vec2(1.3, 3.2), ${f(scars)}*.7), .7*scratch(flat_*vec2(2.7, 7.1) + 5.3, ${f(scars)}*.8))*(.5 + .8*fine.g);
      // 三四道并排的耙痕，和一圈发白的圆疤
      vec2 g = flat_*1.1 + 8.7, c = floor(g), o = fract(g) - .5; vec3 r = dice(c); o -= (r.xy - .5)*.4;
      float rake = step(1. - .45*${f(scars)}, r.z)*smoothstep(.3, .2, abs(o.x))*smoothstep(.1, .07, abs(o.y))*smoothstep(.2, .45, cos((o.y + .25*o.x*o.x)*150. + (mid.g - .5)*3.) - .5)*smoothstep(.0, .12, .27*dice(vec2(floor((o.y + .25*o.x*o.x)*23.87 + .5), c.x)).x + .06 - abs(o.x))*fadeDetail(g.y*24.);
      float spot = 0.; { vec3 g3 = q*2.1 + 1.9, k = floor(g3 - .5); for (int i = 0; i < 8; i++) { vec3 id = k + vec3(i & 1, (i >> 1) & 1, i >> 2), h = dice(id), d = g3 - id - .5 - (h - .5)*.5;
        float deepIn = dot(d, m), away = length(d - m*deepIn) + .03*(fine.r - .5), size = .06 + .09*h.x; spot = max(spot, step(abs(deepIn), .3)*step(1. - .4*${f(scars)}, h.z)*(smoothstep(size, size*.8, away)*.4 + .7*(1. - smoothstep(.0, .025, abs(away - size))))); } }
      float pale = clamp((old + .8*rake)*smoothstep(.72, .82, max(abs(m.x), max(abs(m.y), abs(m.z)))) + spot, 0., 1.); albedo = mix(albedo, vec3(.36, .36, .345), pale*.5); }` : ''}
    rough = mix(.82, .6, mid.g);
    float shell = 0.; vec3 knob = vec3(0.);
    ${growth > 0 ? /* glsl */ `{ // 藤壶：挤成一丛，丛心的大、边上的小；有高有矮有歪，有的缺一瓣，有的掉了只剩一圈底印；周围一圈皮发白
      vec3 g = q*15., k = floor(g), side = vec3(0.), own = vec3(0.); float best = 9., near_ = 0., here = textureLod(uNoise, q.xy*.5 + q.z*vec2(.31, .17) + 1.7, 0.).g;
      if (here > ${f(0.6 - 0.28 * growth)}) for (int i = 0; i < 27; i++) { vec3 id = k + vec3(i%3, (i/3)%3, i/9) - 1., h = dice(id + 3.), d = g - id - .5 - (h - .5)*.8, at = (id + .5)/15.;
        float herd = textureLod(uNoise, at.xy*.5 + at.z*vec2(.31, .17) + 1.7, 0.).g*.62 + textureLod(uNoise, at.xz*1.3 + at.y*.4, 0.).g*.38, crowd = smoothstep(${f(0.785 - 0.28 * growth)}, ${f(0.835 - 0.28 * growth)}, herd);
        if (h.y > crowd*.92) continue; float in_ = dot(d, m); vec3 long_ = normalize(cross(m, h.zxy - .5)), out_ = d - m*in_; out_ -= long_*dot(out_, long_)*.42*h.x;
        out_ /= .1 + (.14 + .42*crowd)*h.z*h.z + .07*h.x; float r = length(out_) + 9.*step(.5, abs(in_));
        near_ = max(near_, crowd*smoothstep(2., 1., r)); if (r < best) { best = r; side = out_; own = h; } }
      vec3 t1 = normalize(cross(m, vec3(.31, .9, .3))), t2 = cross(m, t1), tip = cross(m, own.yzx - .5);
      vec3 lid = side - tip*.55; float turn = atan(dot(side, t2), dot(side, t1)), lost = step(.6, fract(own.x*5.3))*smoothstep(.35, .75, cos(turn - own.z*37.)), gone = step(.8, fract(own.z*11.7));
      float on = fadeDetail(g*.7), hole = .2 + .16*fract(own.y*9.1) + .5*lost, mouth = max(smoothstep(hole + .04, hole - .05, length(lid)*(1. + .16*cos(turn*4. + own.x*9.))), gone*smoothstep(.86, .74, best)), wall = smoothstep(1., .9, best)*(1. - mouth);
      float many = 7. + floor(fract(own.x*3.7)*6.), rib = .5 + .5*cos(turn*many + own.y*6. + 1.4*cos(turn*2. + own.z*9.));
      shell = on*smoothstep(1.03, .97, best); albedo = mix(albedo, vec3(.27, .27, .25), .3*near_*(1. - shell));
      vec3 lime = mix(albedo*1.5, vec3(.31, .29, .24)*(.7 + .5*own.y), .72)*(.6 + .28*rib + .3*own.z)*(1.2 - .6*best), pit = mix(vec3(.014, .012, .01), albedo*.7 + .05, max(gone, .8*lost*smoothstep(.2, .7, best)));
      albedo = mix(albedo, mix(lime, pit, mouth)*(.75 + .4*fine.r), shell);
      albedo *= 1. - .6*on*(1. - .7*gone)*smoothstep(1.3, 1.02, best)*(1. - shell);
      cut *= 1. - shell; vec3 up = normalize(side + 1e-5); float tall = (.45 + .75*own.y)*(1. - .75*gone);
      knob = (-up*wall*(.95 - .3*best)*(1. + .5*dot(up, normalize(tip + 1e-5))) + normalize(lid + 1e-5)*smoothstep(.08, .2, length(lid))*mouth*(1. - gone)*1.2)*on*tall + cross(m, up)*on*wall*.3*(1. - gone)*sin(turn*many + own.y*6. + 1.4*cos(turn*2. + own.z*9.)); }` : ''}
    // 湿：皮上一层水膜，薄厚不匀；水往低处挂，裂纹里先亮
    float film = ${f(wet)}*smoothstep(${f(0.75 - 0.75 * wet)}, ${f(1.05 - 0.6 * wet)}, mid.a*.5 + mass.b*.5 + .1)*(1. - .8*shell);
    albedo *= 1. - .32*film; rough = mix(rough, .2 + .16*fine.g, film);
    n = bumped(bumped(n, q*1.7 + 3.1, .02*unit_, m), q*9., .0022*unit_, m);
    // 起伏都是算好的坡，不靠相邻像素求差，近看才没有颗粒
    vec3 dips = leanBig*vec3(1., 1.2, 1.2)*bank(big.y - big.x, .16)*.085*deep*show ;
    dips += leanTiny*bank(small.y - small.x, .2)*.05*(.3 + deep)*near;
    n = leaned(n, q*unit_, (dips + cut)*(1. - .35*film)*(1. - shell) + knob);
    glow += albedo*(uHorizon*.3 + uZenith*.4)*smoothstep(.3, -1., n.y);
  }`,
});

/**
 * 鱼鳞：前一片压着后一片，每片朝向略有不同，转身时一片片闪。背深、两侧亮、肚子浅。蛇、蜥蜴把 shine 调低也能用。
 *
 *   createSolids(stage, {geometry, ...scales({color: hex('#33473f'), belly: hex('#d8d2bd'), size: .07, head: .55})});
 *
 *   along 身子顺着自己的哪个轴，头在正的那一端，背朝自己的 +y；size 一片鳞多大，用模型自己的单位
 *   head  头从 along 轴上哪儿开始，再往前没有鳞，是光滑的头骨和鳃盖；shine 银光有多亮，0 到 1
 */
export const scales = ({color = hex('#3b4d45'), belly = hex('#cfcab8'), size = 0.08, along = 'x', head = 1e3, shine = 0.7}: {
  color?: V3; belly?: V3; size?: number; along?: 'x' | 'z'; head?: number; shine?: number;
} = {}) => ({
  color, roughness: 0.4, declare: HIDE,
  surface: /* glsl */ `{
    vec3 own = vOwn.${along === 'x' ? 'xyz' : 'zyx'}, m = normalize(vOwnN.${along === 'x' ? 'xyz' : 'zyx'}), up_ = normalize(vOwnN);
    vec4 mass = noiseOn(own*${f(0.12 / size)} + vApart.xyz*7., m), mid = noiseOn(own*${f(0.5 / size)}, m);
    float back = up_.y + .35*(mass.r - .5), skull = smoothstep(${f(head - 0.5 * size)}, ${f(head)}, own.x + .4*${f(size)}*(mid.g - .5));
    // 一列列错开半片；几片都盖得到的地方，归最靠头的那一片
    vec2 p = flatOn(own, m)*${f(1 / size)}, on_ = vec2(0.), id = vec2(0.); float row = floor(p.x*2.), hit = 0.;
    for (int i = 2; i > -2; i--) { float x = row + float(i), y = floor(p.y + .5*mod(x, 2.)) + .5 - .5*mod(x, 2.); vec2 d = p - vec2(x*.5, y); if (hit < .5 && dot(d, d) < .42 && d.x < .3) { hit = 1.; on_ = d; id = vec2(x, y); } }
    vec3 h = dice(id); float r = length(on_)/.648, near = fadeDetail(p)*(1. - skull)*smoothstep(.0, .22, abs(abs(m.y) - abs(m.z))), rim = smoothstep(.72, .97, r)*step(on_.x, .1);
    float ray = .5 + .5*cos(atan(on_.y, on_.x + .5)*46.)*fadeDetail(p*6.), fan = smoothstep(.25, -.5, on_.x);
    // 颜色：背深，侧面银，肚子浅；每片根上深、边上亮
    vec3 flank = mix(vec3(dot(uColor, vec3(.3, .6, .1))), uColor, .45)*2.4 + ${f(0.12 * shine)};
    albedo = mix(uColor*(.55 + .6*mass.g), flank, smoothstep(.75, .1, back)); albedo = mix(albedo, ${v(belly)}*.85, smoothstep(-.1, -.7, back));
    albedo *= mix(.92, .62 + .55*fan + .2*(h.x - .5), near)*(1. - .1*ray*near*fan); albedo *= 1. - .5*near*smoothstep(.0, .3, on_.x)*(1. - rim); albedo += .06*rim*near;
    // 侧线：从鳃后到尾一条细的深线
    albedo *= 1. - .35*near*smoothstep(.16, .05, abs(p.y - .5 - .8*sin(own.x*${f(0.12 / size)})))*step(.6, abs(m.z));
    { float sheen = ${f(shine)}*smoothstep(.95, .3, back)*(1. - .55*skull); vec3 hue = .5 + .5*cos(vec3(0., 2.1, 4.2) + 5.*dot(n, normalize(cameraPosition - vWorld)) + 2.*h.y + 3.*mass.a);
      albedo = mix(albedo, albedo*(.75 + .6*hue), .4*sheen); metal = .55*sheen; rough = mix(.5, .27 + .16*h.y, sheen) + .15*mid.r*skull; }
    vec3 tilt = vec3((h.xy - .5)*.34, 0.) + vec3(on_*vec2(.32, .42)/.648, 0.)*smoothstep(.2, 1., r) - vec3(.13, 0., 0.) + vec3(on_/max(length(on_), .01), 0.)*rim*.9 + vec3(0., .1*sin(atan(on_.y, on_.x + .5)*46.)*fan*fadeDetail(p*6.), 0.);
    if (abs(m.y) > max(abs(m.x), abs(m.z))) tilt = tilt.xzy; else if (abs(m.x) > abs(m.z)) tilt = tilt.zyx;
    n = leaned(bumped(n, own*${f(0.5 / size)}, .014*${f(size)}*vUnit*skull, m), own*vUnit, -tilt*near);
    glow += albedo*(uHorizon*.3 + uZenith*.4)*smoothstep(.3, -1., n.y);
  }`,
});

/**
 * 短毛：在身子外面套几层薄壳，每层只留下毛的断面，轮廓就有一圈毛边，逆光时发亮。狗、兔、熊、鹿、小牛、毛绒玩具。
 *
 *   createSolids(stage, {...fur(three, geometry, {color: hex('#8a6543'), belly: hex('#e9dcc6'), length: .05})});
 *
 *   length 毛多长，用模型自己的单位，身子粗细的 3% 到 8%；comb 毛往哪边倒，默认头朝 +x、往后往下倒
 *   trim   哪儿的毛短：给一个点，返回 0 到 1，鼻头、眼眶、爪心写 0；layers 套几层，远景 4 层够，近景 10 层
 */
export const fur = (three: typeof THREE, skin: THREE.BufferGeometry, {color = hex('#8a6a4a'), belly, length = 0.05, comb = [-1, -0.45, 0], trim = () => 1, layers = 8}: {
  color?: V3; belly?: V3; length?: number; comb?: V3; trim?: (p: V3) => number; layers?: number;
} = {}) => {
  const [at, up] = [skin.getAttribute('position'), skin.getAttribute('normal')], count = at.count;
  const faces = skin.index ? Array.from(skin.index.array) : Array.from({length: count}, (_, i) => i);
  const [position, normal, root, tall]: number[][] = [[], [], [], []], index: number[] = [];
  const long = Array.from({length: count}, (_, i) => length * trim([at.getX(i), at.getY(i), at.getZ(i)]));
  for (let layer = layers; layer >= 0; layer -= 1) {                          // 外层先画，里头被挡住的就不用算
    const h = layer / layers, from = position.length / 3;
    for (let i = 0; i < count; i += 1) {
      const [n, p] = [[up.getX(i), up.getY(i), up.getZ(i)], [at.getX(i), at.getY(i), at.getZ(i)]], down = n[0]! * comb[0] + n[1]! * comb[1] + n[2]! * comb[2];
      for (let k = 0; k < 3; k += 1) { position.push(p[k]! + long[i]! * (n[k]! * h * (1 - 0.3 * h) + (comb[k]! - n[k]! * down) * h * h * 0.75)); normal.push(n[k]!); root.push(p[k]!); }
      tall.push(h);
    }
    for (let i = 0; i < faces.length; i += 3) { const [a, b, c] = [faces[i]!, faces[i + 1]!, faces[i + 2]!]; if (!layer || long[a]! + long[b]! + long[c]! > length * 0.1) index.push(from + a, from + b, from + c); }
  }
  const geometry = new three.BufferGeometry();
  geometry.setAttribute('position', new three.Float32BufferAttribute(position, 3)); geometry.setAttribute('normal', new three.Float32BufferAttribute(normal, 3));
  geometry.setAttribute('aRoot', new three.Float32BufferAttribute(root, 3)); geometry.setAttribute('aTall', new three.Float32BufferAttribute(tall, 1)); geometry.setIndex(index);
  return {
    geometry, color, roughness: 0.9, thin: true, through: color.map(c => c * 0.75) as V3, declare: HIDE,
    surface: /* glsl */ `{
      vec3 m = normalize(vOwnN); vec2 p = flatOn(vRoot, m)*${f(9 / length)}, c = floor(p); vec3 h = dice(c); float near = fadeDetail(p);
      vec4 mass = noiseOn(vRoot*${f(0.06 / length)} + vApart.xyz*7., m), tuft = noiseOn(vRoot*${f(0.5 / length)}, m);
      float high = (.45 + .55*h.x)*(.45 + 1.1*tuft.g), r = length(fract(p) - .5 - (h.yz - .5)*.5);
      if (vTall > .02 && (vTall > mix(.35, high, near) || r > mix(1., .62*sqrt(max(1. - vTall/high, 0.)), near))) discard;
      ${belly ? `{ float under = smoothstep(.1, -.4, m.y + .5*(mass.r - .5) + .2*(tuft.r - .5)); albedo = mix(albedo, ${v(belly)}, under); through = mix(through, ${v(belly)}*.75, under); }` : ''}
      float shade = (.42 + .7*sqrt(vTall))*(.82 + .32*h.y)*(.8 + .4*mass.g)*(.8 + .4*tuft.g); albedo *= shade; through *= shade;
      n = normalize(n + (h.zxy - .5)*.4*near); float edge = 1. - max(dot(n, normalize(cameraPosition - vWorld)), 0.); albedo *= 1. + .7*edge*edge;
      glow += albedo*(uHorizon*.5 + uZenith*.4)*smoothstep(.4, -1., n.y);
    }`,
  };
};
