/**
 * 一片落叶松：跟前的一根根枝、一簇簇针叶都画，远一点的画成一层层碎边的伞，再远只剩一个个尖，能一直长到天边的山脊上。split.ts 里用。
 *
 *   const woods = createLarches(stage, trees, {eye: [0, 0, 8]});      // trees：每棵站在哪、多高、转多少、往哪歪；eye 是镜头站的地方，离它近的画得细
 *   const shadow = createShadow(stage, woods.casters, {center: [0, 0, 0], reach: 30}); shadow.cover(...woods.parts);
 *   objects 里放 ...woods.parts.map(one => one.mesh)
 *
 * 林子为什么不像一排电线杆：每棵的高矮、粗细、歪斜、深浅都差一点；树根鼓出几道棱，树干底下留着几截枯枝；树皮竖着裂，宽一条窄一条；
 * 影子图照不到的地方，树干照样一截亮一截暗，像从树冠里漏下来的光；树冠靠干的地方暗、梢上亮，一层压着一层，看着才有肚子；金黄里夹几片常青的，一大片才有远近。
 * 从高处看下去最容易像一块麦田。让它像林子的是这几样：树冠下半截很暗，亮的只有尖，前一棵的尖才跳得出来；高矮胖瘦差开；
 * 一块地一个颜色、一个高矮，中间空出防火道；再放一样大家知道多大的东西，见 split.ts 里的瞭望塔。
 * 换成别的：color、through 换成绿的就是夏天；from 写 .08、long 写 3.2 就是云杉，再把 color 压暗。
 */
import {hex, mix, scale, seededRandom, type V3} from '../../stage/maths';
import {createSolids, type Solids} from '../../stage/solids';
import type {Stage} from '../../stage/types';

/** 一棵树。thick 是干有几倍粗，wide 是树冠有几倍宽，lean 往两边各歪多少（弧度），tone 0 亮到 1 深，green 是常青的 */
export type Tree = {at: V3; tall: number; turn: number; thick?: number; wide?: number; lean?: [number, number]; tone?: number; green?: boolean};

/** 形状照十八米高的一棵捏，存的时候按树高收成 1 */
const TALL = 18, PLATES = 12;
const unit = (a: V3): V3 => scale(a, 1 / (Math.hypot(...a) || 1));
/** 树冠多宽，米。u 是从冠底到树尖走了几成 */
const spread = (u: number, long: number) => long * Math.min(1, 0.6 + 2.4 * u) * (1 - u) ** 0.9 + 0.1;

function sheets({three}: Stage, name: string) {
  const at: number[] = [], out: number[] = [], own: number[] = [], faces: number[] = [];
  return {
    point(p: V3, n: V3, data: [number, number, number, number]) { at.push(p[0] / TALL, p[1] / TALL, p[2] / TALL); out.push(...n); own.push(...data); return at.length / 3 - 1; },
    /** 四个角：a、b 一头，c、d 一头。从外面看过去 a 到 b 到 d 是逆时针，绕反了看见的就是里面那层 */
    quad(a: number, b: number, c: number, d: number) { faces.push(a, b, d, a, d, c); },
    done() {
      const geometry = new three.BufferGeometry();
      geometry.setAttribute('position', new three.Float32BufferAttribute(at, 3));
      geometry.setAttribute('normal', new three.Float32BufferAttribute(out, 3));
      geometry.setAttribute(name, new three.Float32BufferAttribute(own, 4));
      geometry.setIndex(faces);
      return geometry;
    },
  };
}

/** 跟前的树冠：每根枝一片平着的、一片垂着的，针叶在面上裁出来。法线一律朝树冠外面，明暗跟着整棵走，才有一团的样子 */
function boughs(stage: Stage, random: () => number, from: number, long: number) {
  const sheet = sheets(stage, 'aSpray'), TIERS = 26, EACH = 5, STEPS = 5;
  for (let i = 0; i < TIERS; i += 1) for (let k = 0; k < EACH; k += 1) {
    const u = (i + 0.9 * random()) / TIERS, turn = (k / EACH) * 6.283 + i * 2.4 + 0.8 * (random() - 0.5), [c, s] = [Math.cos(turn), Math.sin(turn)], far = spread(u, long) * mix(0.7, 1.15, random());
    const root = mix(from, 0.985, u) * TALL, lift = mix(-0.08, 0.8, u), sag = mix(0.4, 0.1, u), roll = 0.8 * (random() - 0.5), seed = random(), hang = 0.3 * Math.min(far, 1.5);
    const high = (v: number) => root + far * (lift * v - sag * v * v + 0.6 * sag * v ** 4);   // 先平着出去，坠下来，梢上又翘一点
    for (const [sides, down] of [[[-1, 0, 1], 0], [[0, 1], 1]] as const) {
      let last: number[] = [];
      for (let a = 0; a <= STEPS; a += 1) {
        const v = a / STEPS, row = sides.map(side => {
          const w = side * (down ? hang : 0.32 * far), flat = down ? 0 : w;
          return sheet.point([c * far * v - s * flat, high(v) - (down ? w : Math.abs(w) * 0.4 - w * roll), s * far * v + c * flat], unit([c * 0.8 - s * 0.45 * side, 0.4 + 0.5 * u, s * 0.8 + c * 0.45 * side]), [far * v, w, far, seed + down]);
        });
        if (a) for (let j = 0; j + 1 < row.length; j += 1) sheet.quad(last[j]!, last[j + 1]!, row[j]!, row[j + 1]!);
        last = row;
      }
    }
  }
  return sheet.done();
}
/** 远一点的树冠：一层层往下搭的伞，边上碎。tiers 层，每层 sides 片 */
function tents(stage: Stage, random: () => number, from: number, long: number, tiers: number, sides: number) {
  const sheet = sheets(stage, 'aSpray');
  for (let i = 0; i < tiers; i += 1) {
    const u = i / tiers, top = mix(from, 1, Math.min(1, (i + 1.75) / tiers)) * TALL, low = mix(from, 1, u) * TALL, wide = spread(u + 0.35 / tiers, long) * 1.32, seed = random(), off = random() * 6.283;
    const jag = Array.from({length: sides}, () => [mix(0.8, 1.2, random()), 0.7 * (random() - 0.6)] as const);
    let last: [number, number] | undefined;
    for (let k = 0; k <= sides; k += 1) {
      const a = off + (k / sides) * 6.283, [c, s] = [Math.cos(a), Math.sin(a)], [far, drop] = jag[k % sides]!, r = wide * far, n = unit([c * 0.85, 0.5, s * 0.85]);
      const now: [number, number] = [sheet.point([c * 0.05 * wide, top, s * 0.05 * wide], unit([c * 0.5, 0.8, s * 0.5]), [0, k * 0.8, wide, seed]), sheet.point([c * r, low + drop * Math.min(1, wide), s * r], n, [wide, k * 0.8, wide, seed])];
      if (last) sheet.quad(now[0], now[1], last[0], last[1]);
      last = now;
    }
  }
  return sheet.done();
}
/** 树干：脚下粗一圈、鼓出几道棱，往上慢慢收，半腰有一点弯。冠底下留几截枯枝 */
function trunk(stage: Stage, random: () => number, from: number, sides: number, rows: number, stubs: number) {
  const sheet = sheets(stage, 'aBark'), ribs = 5 + Math.floor(random() * 3), [p, q, seed] = [random() * 6.28, random() * 6.28, random()];
  const bend = (y: number): [number, number] => { const k = 0.13 * Math.min(1, y / 4); return [k * (Math.sin(y * 0.42 + p) - Math.sin(p)), k * (Math.sin(y * 0.35 + q) - Math.sin(q))]; };
  const thick = (y: number, a: number) => 0.16 * (0.06 + 0.94 * (1 - y / TALL) ** 0.85) * (1 + 0.3 * Math.exp(-Math.max(y, 0) / 0.13) + 0.36 * Math.exp(-Math.max(y, 0) / 0.3) * (0.5 + 0.5 * Math.cos(ribs * a + p + 0.7 * Math.sin(2 * a + q))) + 0.035 * Math.sin(3 * a + y * 1.7 + q));
  let last: number[] = [];
  for (let i = 0; i <= rows; i += 1) {
    const y = i ? TALL * 0.99 * (i / rows) ** 2.1 : -0.25, [x, z] = bend(Math.max(y, 0));
    const ring = Array.from({length: sides + 1}, (_, k) => { const a = (k / sides) * 6.283, r = thick(y, a); return sheet.point([x + r * Math.cos(a), y, z + r * Math.sin(a)], [Math.cos(a), 0.02, Math.sin(a)], [(k / sides) * PLATES, y, 0, seed]); });
    if (i) for (let k = 0; k < sides; k += 1) sheet.quad(ring[k]!, ring[k + 1]!, last[k]!, last[k + 1]!);
    last = ring;
  }
  for (let i = 0; i < stubs; i += 1) {
    const y = mix(1.9, from * TALL + 0.8, (i + random()) / stubs), a = random() * 6.283, [x, z] = bend(y), long = mix(0.12, 0.95, random() ** 1.8), up = 0.5 * (random() - 0.6), r = mix(0.006, 0.013, random());
    let before: number[] = [];
    for (const v of [0, 0.5, 1]) {
      const far = 0.1 + long * v, h = y + long * (up * v - 0.25 * v * v), w = r * (1 - 0.75 * v);
      const ring = [0, 1, 2, 3].map(k => { const t = (k / 3) * 6.283, [e, f] = [Math.cos(t) * w, Math.sin(t) * w]; return sheet.point([x + Math.cos(a) * far - Math.sin(a) * e, h + f, z + Math.sin(a) * far + Math.cos(a) * e], unit([-Math.sin(a) * Math.cos(t), Math.sin(t), Math.cos(a) * Math.cos(t)]), [k, y, 1, seed]); });
      if (v) for (let k = 0; k < 3; k += 1) sheet.quad(ring[k]!, ring[k + 1]!, before[k]!, before[k + 1]!);
      before = ring;
    }
  }
  return sheet.done();
}

/** 风里整棵轻轻晃，梢上动得多；挨着的几棵前后脚，像风走过去 */
const SWAY = /* glsl */ `uniform float uTime;
  void warp(inout vec3 p, inout vec3 n){ vec2 root = instanceMatrix[3].xz; float t = uTime*1.2 - dot(root, vec2(.12, .05)); p.xz += p.y*p.y*(.0045*sin(t) + .002*sin(t*2.3 + root.x))*vec2(1., .4); }`;
/** 每棵深浅不同；常青的换成墨绿 */
const TINT = /* glsl */ `
  vec3 tint(vec3 c, float light){ return vPick.y > .5 ? vec3(.052, .085, .036)*mix(1.25, .7, vPick.x)*light : c*mix(vec3(1.18, 1.26, 1.2), vec3(.96, .74, .6), vPick.x)*light; }`;
/** 跟前的枝：小枝斜着往前岔，长短、角度各不相同，上面一簇簇针叶。远到分不清，就换成一片碎边 */
const NEEDLES = (from: number) => /* glsl */ `{
  float a = vSpray.x, b = abs(vSpray.y), v = a/vSpray.z, seed = fract(vSpray.w), hang = step(1., vSpray.w), side = step(0., vSpray.y);
  float most = hang > .5 ? .3*min(vSpray.z, 1.5)*smoothstep(0., .2, v)*(1. - .55*v) : .32*vSpray.z*smoothstep(0., .16, v)*sqrt(max(1. - v, 0.))*(1. + .25*sin(a*9. + seed*40.));
  float px = max(length(vec2(dFdx(a), dFdy(a))), length(vec2(dFdx(vSpray.y), dFdy(vSpray.y)))), tone = .5; bool leaf = false, stick = b < .009*(1. - v) + .002;
  if (px*(.8 + .5*seed) < .017) {
    const float GAP = .07; float lean = hang > .5 ? .25 : .62, first = floor((a - b*lean)/GAP);
    for (int i = -1; i <= 1; i++) {
      float one = first + float(i); vec3 d = dice(vec3(one, floor(seed*997.), side + hang*2.));
      vec2 way = normalize(vec2(lean + .8*(d.x - .5), 1.)), at = vec2(a - (one + .5 + .7*(d.y - .5))*GAP, b); float along = dot(at, way), off = abs(at.x*way.y - at.y*way.x), long_ = most*(.45 + .75*d.z);
      if (along < 0. || along > long_) continue;
      float tuft = floor(along/.04); vec3 e = dice(vec3(tuft, one, floor(seed*997.) + side)); vec2 o = vec2(along - (tuft + .5 + .4*(e.y - .5))*.04, off);
      if (length(o) < .034*(.7 + .5*e.x)*(.74 + .26*cos(atan(o.y, o.x)*7. + e.z*6.28))) { leaf = true; tone = e.x; } else if (off < .0028) stick = true;
    }
  } else {
    vec4 g = texture2D(uNoise, vec2(a - b*.55, b*1.5)*.3 + seed*5.3);
    leaf = b < most && g.b*.7 + g.g*.3 > mix(.34, .58, b/max(most, 1e-3)); stick = stick && px < .03; tone = g.a;
  }
  if (!leaf && !stick) discard;
  bool wood = !leaf; float shut = mix(.4, 1.1, smoothstep(.08, .9, v))*mix(.78, 1.05, smoothstep(${from.toFixed(2)}, .9, vLocal.y));   // 靠干的、压在底下的暗
  albedo = wood ? vec3(.21, .135, .08) : tint(albedo, shut*mix(.8, 1.25, tone)); through = wood ? vec3(0.) : tint(through, shut*mix(.7, 1.3, tone))*(vPick.y > .5 ? .4 : 1.);
  n = normalize(normalize(vNormalW) + .55*(dice(vec3(floor(a*14.), floor(vSpray.y*14.), seed*97.)) - .5));
}`;
const TENTS = (from: number) => /* glsl */ `{
  float v = vSpray.x/vSpray.z; vec4 g = texture2D(uNoise, vec2(vSpray.y*.3 + vSpray.w*3.7 + vPick.z, vSpray.x*.16 + vSpray.w)), h = texture2D(uNoise, vec2(vSpray.y*.9, vSpray.x*.5) + vPick.zw);
  // 一层是一圈枝：靠干的地方连成片，往外一根根分开，梢上收成尖，每根长短不同，两边再碎一点。整片的伞边近看像布帐篷
  float at_ = vSpray.y*1.7 + vPick.w*7., off = fract(at_) - .5, t = v/mix(.68, 1., dice(vec3(floor(at_), floor(vSpray.w*97.), floor(vPick.z*97.))).x), many = smoothstep(.35, .9, fwidth(at_));
  if (mix(abs(off)*2., .4, many) + .75*(h.g - .5) + .45*(g.b - .5) > 2.1*(1. - t)) discard;
  float shut = mix(.2, 1.2, smoothstep(.28, .98, v))*mix(.3, 1.12, smoothstep(${(from + 0.04).toFixed(2)}, .93, vLocal.y));   // 上一层压着的地方暗下去，一层是一层；下半截让旁边的树挡着，只有尖是亮的
  albedo = tint(albedo, shut*mix(.78, 1.25, h.a)); through = tint(through, shut*mix(.22, .42, h.a))*(vPick.y > .5 ? .4 : 1.);              // 一根枝透光，一整棵不透，背着太阳那半边要暗下去
  n = normalize(normalize(vNormalW) + .7*(vec3(h.r, g.g, h.b) - .5) + 1.3*(1. - many)*off*normalize(cross(vec3(0., 1., 0.), vNormalW) + 1e-4));   // 一根枝半边朝着太阳，半边背着
}`;
/** 树皮：竖着裂开的厚皮，宽一条窄一条、长短不齐，中间灰褐，有的边上翘起来露出一点红；缝是深褐，别用黑，黑了像画上去的格子。离远了化成平均的颜色，一截亮一截暗 */
const BARK = /* glsl */ `{
  float high = max(vBark.y, 0.), px = max(length(vec2(dFdx(vBark.y), dFdy(vBark.y)))*.6, length(vec2(dFdx(vBark.x), dFdy(vBark.x)))*.08), seen = 1. - smoothstep(.012, .05, px);
  vec4 g = texture2D(uNoise, vec2(vBark.x/${PLATES}.*2., vBark.y*.16) + vPick.xy), fine = texture2D(uNoise, vec2(vBark.x/${PLATES}.*5., vBark.y*.3) + vPick.zw);
  vec3 old = mix(vec3(.2, .145, .11), vec3(.33, .25, .195), g.g*.7 + fine.b*.3); old *= mix(mix(.45, 1.05, smoothstep(.4, .6, texture2D(uNoise, vec2(vPick.z*9., vBark.y*.05)).g)), 1., seen);
  if (vBark.z > .5) albedo = vec3(.2, .16, .13);
  else if (seen > 0.) {
    vec2 q = vec2(vBark.x + .8*(g.g - .5) + .3*(fine.b - .5), vBark.y*1.9 + .7*sin(vBark.x*2.09 + vPick.x*6.)), base = floor(q); float near_ = 9., next_ = 9.; vec3 who = vec3(.5);
    for (int i = 0; i < 9; i++) { vec2 c = base + vec2(float(i%3), float(i/3)) - 1.; vec3 d = dice(vec3(mod(c.x, ${PLATES}.), c.y, floor(vBark.w*97. + vPick.x*61.))); vec2 o = (c + .1 + .8*d.xy - q)*vec2(1., .85); float r = dot(o, o); if (r < near_) { next_ = near_; near_ = r; who = d; } else next_ = min(next_, r); }
    float edge = sqrt(next_) - sqrt(near_) + .12*(fine.b - .5), plate = smoothstep(0., .14 + .2*who.y, edge);
    vec3 skin = old*mix(.86, 1.2, who.z)*(.78 + .44*fine.b); skin = mix(vec3(.3, .165, .11), skin, max(step(who.x, .6), smoothstep(.08, .3, edge))); skin = mix(vec3(.105, .068, .05), skin, plate);
    albedo = mix(old*.8, skin, seen); n = leaned(n, vec3(plate + .3*fine.b), vec3(.012*seen, 0., 0.));
  } else albedo = old*.8;
  float moss = smoothstep(.5, .72, g.g*.6 + .5*exp(-high/.5) + .15*fine.b);
  if (vBark.z < .5) albedo = mix(albedo, vec3(.19, .2, .095), .4*moss);
  albedo *= mix(.72, 1., smoothstep(0., .35, high));
}`;

export type Woods = ReturnType<typeof createLarches>;
export function createLarches(stage: Stage, trees: Tree[], {eye = [0, 0, 0], near = 30, middle = 190, from = 0.36, long = 2.5, color = hex('#e0a02a'), through = [0.66, 0.36, 0.05], seed = 5}: {
  /** 镜头站在哪。离它 near 米以内画枝，middle 以内画伞和干，再远不画干，最远只剩几层尖 */ eye?: V3; near?: number; middle?: number;
  /** 枝从几成高长起，最长几米（照十八米高的树说） */ from?: number; long?: number;
  /** 针叶的颜色，逆着光透出来的颜色 */ color?: V3; through?: V3; seed?: number;
} = {}) {
  const random = seededRandom(seed), parts: Solids[] = [], casters: Solids[] = [];
  const pick = (list: Tree[]) => list.map(({tone = random(), green}) => [tone, green ? 1 : 0, random(), random()]);
  const plant = (list: Tree[], crown: ReturnType<typeof boughs>, stem: ReturnType<typeof trunk> | undefined, surface: string, casts: boolean) => {
    if (!list.length) return;
    const who = pick(list), leaves = createSolids(stage, {geometry: crown, count: list.length, pick: i => who[i]!, color, roughness: 1, gloss: 0, thin: true, through, warp: SWAY, declare: TINT, surface});
    const wood = stem && createSolids(stage, {geometry: stem, count: list.length, pick: i => who[i]!, color: [0.3, 0.23, 0.18], roughness: 0.95, gloss: 0.3, warp: SWAY, surface: BARK});
    list.forEach(({at, tall, turn, thick = 1, wide = 1, lean: [x, z] = [0, 0]}, i) => { leaves.place(i, at, [tall * wide, tall, tall * wide], [x, turn, z]); wood?.place(i, at, [tall * thick, tall, tall * thick], [x, turn, z]); });
    for (const one of wood ? [leaves, wood] : [leaves]) { one.commit(); parts.push(one); if (casts) casters.push(one); }
  };
  const far = (one: Tree) => Math.hypot(one.at[0] - eye[0], one.at[2] - eye[2]), close = trees.filter(one => far(one) < near), between = (from_: number, to: number) => trees.filter(one => far(one) >= from_ && far(one) < to);
  for (let kind = 0; kind < 3; kind += 1) plant(close.filter((_, i) => i % 3 === kind), boughs(stage, random, from, long), trunk(stage, random, from, 28, 34, 15), NEEDLES(from), true);   // 三种长相轮着用
  plant(between(near, middle), tents(stage, random, from, long, 10, 9), trunk(stage, random, from, 7, 9, 0), TENTS(from), false);
  plant(between(middle, middle * 2.4), tents(stage, random, from, long * 1.05, 7, 7), undefined, TENTS(from), false);
  plant(between(middle * 2.4, Infinity), tents(stage, random, Math.min(from, 0.3), long * 1.15, 3, 6), undefined, TENTS(from), false);
  return {parts, casters, dispose() { for (const one of parts) one.dispose(); }};
}
