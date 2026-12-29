/**
 * 同一面坡，中间一条能推的线：左边是 1964 年春天，坡是光的，一个姑娘蹲在那里栽下一棵小苗；右边是六十年后，
 * 小苗长成了大树，姑娘成了老人，拍拍它的树干。线推到头，她抬起头，镜头跟着她的眼睛顺树干一路升上去，看见一整片金黄的林子。
 *
 * 什么题目用它：同一个地方的从前和现在，做了和没做，两种选择。只差一样东西最有力，这里差的是树。
 * 接缝在哪：没有切换。两幕用同一个机位函数 cameraAt，线推到哪，两边就各露到哪；推到头，人已经站在后一幕里。
 * 亮点各管各的，只要其中一样就拿那一段：
 *   线怎么走       LINE 一张表：先进来，左右晃两下让人两边都看清，再压向右边停一停，好像从前那边还占着上风，然后一把推到头
 *   两边对得上     landAt 是同一片坡、同三道山梁，树和苗是同一棵，人在同一处。线从小苗上推过去，当场换成树干
 *   一样的手势     姑娘拍实脚下的土，老人拍拍树干，都穿红衣裳，不用一个字就知道是谁
 *   抬头带着镜头   人先抬头，镜头才往上走，最后越过树梢。前面一直贴着地，这一下才开阔
 *   一眼知道多大   满山树尖像一块麦田。standAt 让林子一块一个颜色、中间留防火道，坡朝着镜头立起来，山梁上再放一座瞭望塔，才看得出那是一百多万亩
 *   一片林子       larch.ts：跟前的画枝，远处的画尖，一直长到天边
 *   天上有动静     geese.ts：林子长起来，雁也来了。镜头停下来以后还有它们在飞、云影在挪，画面就不会定住
 *   一屏放多少     左右各一行大字，推完收走，最后只剩一句
 * 竖屏写 split('portrait')：机位不用动，字摆开、大雁往里挪一点。横竖的差别只在 build 里 tall 那几处。
 * 换成别的：两幕各写各的 build，共用机位和地形就行。差的那样东西要穿过画面正中，线推过去才看得见它变。
 * 光从旁边来：太阳在右边偏高，人脸、树皮、每一道山梁都是半明半暗，天也最蓝。换成正对着镜头照，这几样就都平了。
 *
 * 说的是河北塞罕坝机械林场，1962 年建场。头两年栽的落叶松活下来的不到百分之八，1964 年春天在马蹄坑栽的那一片活了九成六，所以左边写 1964；
 * 人工林一百一十二万亩，画面上只说“一百多万亩”。光明日报 2017-08-31 的报告会摘登、新华社 2017-08-03 的通讯，几个数都对得上。
 * 树多高：当地五十四年的落叶松实测十七到二十米、胸径二十五到二十八厘米、一公顷四百多到九百多棵（《中南林业科技大学学报》2025 年第 8 期），
 * 另一处四十二年的平均二十一米多（《陆地生态系统与保护学报》2023 年第 5 期）。这里照十八米半、三四米一棵搭，字上不提多高。
 * 人是照题目捏的，不是哪一位真人。
 */
import {createActing, createActor} from '../../stage/actor';
import {grades} from '../../stage/cinema';
import {person} from '../../stage/figure';
import type {Frame} from '../../stage/frame';
import {createGrass} from '../../stage/grass';
import {add, clamp01, curve, ease, hex, mix, mix3, scale, seededRandom, softEase, type V3} from '../../stage/maths';
import {createPage} from '../../stage/page';
import {createFilm, type Scene} from '../../stage/scenes';
import {createSky} from '../../stage/sky';
import {createShadow, createSolids} from '../../stage/solids';
import {createText} from '../../stage/text';
import {sunAt, type Timeline} from '../../stage/timeline';
import type {CameraPose, Light, Path, Stage} from '../../stage/types';
import {createWorkshop, skins} from '../../stage/workshop';
import {createGeese} from './geese';
import {createLarches, type Tree} from './larch';

/** 线走到画面横向几成处：[第几秒, 几成] */
const LINE: [number, number][] = [[0.6, 1], [1.7, 0.56], [2.6, 0.47], [3.4, 0.56], [4.2, 0.5], [5.2, 0.76], [6, 0.78], [6.7, 0.76], [8, 0]];
const PUSHED = LINE[LINE.length - 1]![0], walk = curve(LINE.map(([at]) => at), LINE.map(([, x]) => x)), lineAt = (t: number) => (t <= LINE[0]![0] ? 1 : clamp01(walk(t)));
/** 小苗、大树都在原点。GIRL_AT、GRANNY_AT 是人站在哪；树多高，米；从几秒升到几秒 */
const GIRL_AT: V3 = [-0.56, 0, 0.26], GRANNY_AT: V3 = [-0.68, 0, 0.36], TALL = 18.5, RISE = [PUSHED + 1, PUSHED + 5.7] as const;
/** 两边同一个机位：先慢慢走近，树在正中，人在它左边；线推完，头先抬起来，身子再往上升，越过树梢，最后看向天边。over 是低头看林子，早一点低，画面里就一直有树尖，不会只剩一片空天 */
const cameraAt = (t: number): CameraPose => {
  const near = softEase(0, PUSHED + 1, t), [from, to] = RISE, gaze = softEase(from, from + 2.3, t), up = softEase(from + 0.5, to + 1.3, t), over = softEase(from + 0.7, to - 0.1, t);
  const still = Math.max(0, t - to + 0.5), on = 2.2 * (still - 1 + Math.exp(-still));   // 升到顶也别停死，一直往前飘着
  const eye: V3 = [mix(-1.1, -0.8, near) - 3.4 * up + 0.28 * on, mix(1.5, 1.36, near) + 43 * up + 0.3 * on, mix(7.5, 5.6, near) + 15 * up - 0.96 * on];
  return {eye, look: add(eye, scale(sunAt(2.4 + 34 * gaze - 37.3 * over, 9.3 + 6.7 * over), 10)), up: [0, 1, 0], fov: mix(36, 40, up), near: 0.2, far: 6000};
};

/** 一道山梁：最高的那条线离这里多远、多高，左右怎么起伏 */
const ridge = (x: number, z: number, far: number, high: number, own: number) => {
  const crest = far * (1 + 0.16 * Math.sin(x / (far * 0.55) + own)), tall = high * (1 + 0.3 * Math.sin(x / (far * 0.42) + own * 2.1) + 0.1 * Math.sin(x / (far * 0.13) + own));
  return tall * softEase(crest * 0.25, crest, -z) * (1 - 0.6 * softEase(crest, crest * 1.5, -z));
};
/** 地面多高：脚下几乎是平的，过了四十米往下沉成一道沟，对面的坡朝着镜头立起来，再往后一道比一道高。两幕用的是同一片 */
const landAt = (x: number, z: number) => 0.22 * Math.sin(x * 0.17 + 0.4) * Math.cos(z * 0.13) * ease(3, 16, Math.hypot(x, z)) - 15 * softEase(40, 125, -z) * (1 - softEase(130, 290, -z)) * (1 + 0.35 * Math.sin(x / 95 + 0.8))
  + Math.max(ridge(x, z, 330, 40, 0.6), ridge(x, z, 800, 98, 2.2), ridge(x, z, 1900, 205, 4.1));
/** 林子是一块一块种的：一块一个年头，高矮、颜色都一样，有的是常青的松和云杉。edge 是离防火道多少米。跟前五十来米是同一块。SLANT 是行往哪边斜，LOOKOUT 是瞭望塔站在哪：正对着一条防火道的尽头，那条道把眼睛领过去 */
const SLANT = 0.47, BLOCK = [112, 80] as const, LOOKOUT = [150, -328] as const;
/** 防火道顺着山势拐，笔直一条像一根杆子。地面的颜色里有同样的两行 */
const bentAt = (x: number, z: number) => [x + 15 * Math.sin(z / 52 + 0.6) + 5 * Math.sin(z / 19), z + 12 * Math.sin(x / 61)] as const;
const standAt = (x: number, z: number) => {
  const [p, q] = bentAt(x, z), u = (Math.cos(SLANT) * p + Math.sin(SLANT) * q) / BLOCK[0], i = Math.floor(u), v = (Math.cos(SLANT) * q - Math.sin(SLANT) * p) / BLOCK[1] + 0.37 * i, j = Math.floor(v);
  if (Math.hypot(x, z) < 56) return {green: false, tone: 0.42, size: 1, edge: 99};
  const random = seededRandom(7001 + i * 131 + j * 17);
  return {green: random() < 0.24, tone: random(), size: mix(0.72, 1.08, random()), edge: Math.min(Math.min(u - i, i + 1 - u) * BLOCK[0], Math.min(v - j, j + 1 - v) * BLOCK[1])};
};
/** 一圈圈往外、越远越疏的地面，从脚下铺到天边 */
const landMesh = ({three}: Stage, [rings, spokes] = [140, 220]) => {
  const spots: number[] = [], faces: number[] = [], geometry = new three.BufferGeometry();
  for (let i = 0; i <= rings; i += 1) for (let j = 0; j <= spokes; j += 1) { const r = 3400 * (i / rings) ** 2.6, a = (j / spokes) * Math.PI * 2, [x, z] = [r * Math.sin(a), r * Math.cos(a)]; spots.push(x, landAt(x, z), z); }
  for (let i = 0; i < rings; i += 1) for (let j = 0; j < spokes; j += 1) { const k = i * (spokes + 1) + j, m = k + spokes + 1; faces.push(k, m, k + 1, k + 1, m, m + 1); }
  geometry.setAttribute('position', new three.Float32BufferAttribute(spots, 3));
  geometry.setIndex(faces);
  geometry.computeVertexNormals();
  return geometry;
};

/** 两边同一个太阳，从右边照过来。天边都是暖白的，往上十度就是蓝：林子里远处的树干才会化进暖雾，头顶的天照样蓝 */
const SUN = sunAt(46, 100);
const spring: Light = {sun: SUN, sunColor: [2.75, 2.55, 2.2], zenith: [0.08, 0.27, 0.88], mid: [0.27, 0.57, 1.14], horizon: [0.98, 1.04, 1.08], glow: [0.2, 0.17, 0.12], shade: [0.42, 0.52, 0.76], bounce: [0.36, 0.3, 0.2], fog: 0};
const autumn: Light = {sun: SUN, sunColor: [3.5, 2.95, 2.1], zenith: [0.08, 0.25, 0.86], mid: [0.25, 0.53, 1.1], horizon: [1.16, 0.93, 0.64], glow: [0.3, 0.22, 0.12], shade: [0.5, 0.53, 0.62], bounce: [0.45, 0.3, 0.12], fog: 0};
/** 林子里空气厚一点，远处的树干才一层层淡下去；升上去就透了，坡上有几块云影慢慢挪 */
const climbAt = (t: number) => softEase(RISE[0] + 0.8, RISE[1], t);
const autumnAt = (t: number): Light => {
  const u = climbAt(t);   // 越过树梢以后背光的一面压暗，一棵一棵才分得开；天边从暖换成冷，远山才退得远，不像沙地
  return {...autumn, horizon: mix3(autumn.horizon, [0.82, 0.94, 1.06], u), shade: mix3([0.5, 0.53, 0.62], [0.27, 0.32, 0.46], u), bounce: mix3([0.45, 0.3, 0.12], [0.2, 0.15, 0.06], u), gobo: {by: 'leaves', size: 230, soft: 0.95, much: 0.62 * u, at: [60 + 9 * t, 40]}, air: {haze: Math.exp(mix(Math.log(1 / 300), Math.log(1 / 4600), u))}};
};

/** 同一个人，马尾从黑到白。姑娘蹲着把土按实，又伸手碰碰苗尖；老人拍拍树干，再抬头看 */
const GIRL = person('woman', {height: 1.7, cut: 'tied', long: 1.3, hair: '#2b211c', top: '#c8372b', pants: '#3b4763', under: '#e7dfcf'}), GRANNY = person('elder', {height: 1.66, cut: 'tied', grey: 0.92, top: '#b3463a', pants: '#4a4a52'});
type Shore = Omit<Path, 'timeline'> & {who: ReturnType<typeof createActing>};
const girlAt = (timeline: Timeline) => createActing(timeline, GIRL, [
  {beat: 'both', at: 0, go: GIRL_AT, turn: 112, squat: true, look: [0, 0.12, 0], right: {to: [-0.1, 0.05, 0.13], hand: 'flat'}, left: {to: [-0.05, 0.05, -0.12], hand: 'flat'}, mood: 'calm'},
  {beat: 'both', at: 0.14, right: {to: [-0.13, 0.13, 0.14], hand: 'flat'}, takes: 0.4},
  {beat: 'both', at: 0.2, right: {to: [-0.09, 0.05, 0.12], hand: 'flat'}, takes: 0.3},
  {beat: 'both', at: 0.29, right: {to: [-0.12, 0.13, 0.14], hand: 'flat'}, takes: 0.4},
  {beat: 'both', at: 0.35, right: {to: [-0.08, 0.05, 0.11], hand: 'flat'}, takes: 0.3},
  {beat: 'both', at: 0.52, look: [0, 0.42, 0], right: {to: [-0.05, 0.4, 0.05], hand: 'loose'}, mood: 'happy', takes: 0.9},
]);
const grannyAt = (timeline: Timeline) => createActing(timeline, GRANNY, [
  {beat: 'both', at: 0, go: GRANNY_AT, turn: 112, look: [0, 1.3, 0], left: 'rest', right: {to: [-0.16, 1.16, 0.09], hand: 'flat'}, bend: -2, mood: 'calm'},
  {beat: 'both', at: 0.93, right: {to: [-0.26, 1.21, 0.15], hand: 'flat'}, takes: 0.3},          // 线推过去，正好看见她拍这两下
  {beat: 'both', at: 0.972, right: {to: [-0.16, 1.15, 0.09], hand: 'flat'}, takes: 0.18},
  {beat: 'after', at: 0.012, right: {to: [-0.25, 1.21, 0.15], hand: 'flat'}, takes: 0.3},
  {beat: 'after', at: 0.052, right: {to: [-0.16, 1.16, 0.09], hand: 'flat'}, takes: 0.18},
  {beat: 'after', at: 0.082, look: [0.1, 7, 0], bend: -16, mood: 'happy', takes: 1},
]);

/** 林子：一行行斜着栽的，后来间伐过，隔三四米一棵；越远越稀，反正叠在一起 */
function woodsAt(random: () => number) {
  const trees: Tree[] = [{at: [0, 0, 0], tall: TALL, turn: 0.6, thick: 1.12, tone: 0.25}], [c, s] = [Math.cos(SLANT), Math.sin(SLANT)];
  const plant = (x: number, z: number, tall: number) => {
    const {green, tone, size, edge} = standAt(x, z);
    if (edge > 4.6) trees.push({at: [x, landAt(x, z) - 0.04, z], tall: tall * size, turn: random() * 6.28, thick: mix(0.6, 1.02, random()), wide: mix(0.82, 1.3, random()), lean: [0.08 * (random() - 0.5), 0.08 * (random() - 0.5)], tone: clamp01(0.7 * tone + 0.6 * (random() - 0.5) + 0.15), green});
  };
  /** 空出来的：树跟前（边上弯弯曲曲的，不然林子的影子是一条直线）、镜头升上去的那条斜道，还有太阳照到老人身上的那条道 */
  const kept = (x: number, z: number) => {
    const along = clamp01(((x + 0.8) * -3.4 + (z - 5.6) * 15) / (3.4 ** 2 + 15 ** 2));
    return Math.hypot(x, z) < 3.1 || (z > -1.4 - 1.5 * Math.sin(x * 0.7 + 0.6) && z < 7.5 && Math.abs(x + 0.9) < 2.9 + 0.3 * (7 - z)) || Math.hypot(x + 0.8 + 3.4 * along, z - 5.6 - 15 * along) < 3.6 || (x > 2.5 && x < 19 && Math.abs(z - 0.42 - 0.177 * x) < 2.2) || Math.hypot(x - LOOKOUT[0], z - LOOKOUT[1]) < 9;
  };
  for (let j = -128; j <= 128; j += 1) for (let i = -128; i <= 128; i += 1) {
    const u = i * 3.6 + 2.3 * (random() - 0.5), v = j * 3.4 + 2.1 * (random() - 0.5), x = c * u - s * v, z = s * u + c * v, side = Math.atan2(x + 4, 28 - z), far = Math.hypot(x, z);
    if (random() < 0.2 || z > 14 || far > 430 || side < (far < 120 ? -0.58 : -0.4) || side > 0.98 || kept(x, z)) continue;
    plant(x, z, TALL * mix(0.68, 1.12, random() ** 0.7));
  }
  for (let r = 430; r < 1250; r += 4 + r * 0.0045) for (let a = -0.4, gap = (4 + r * 0.0045) / r; a < 0.98; a += gap) {
    const far = r + gap * r * (random() - 0.5), turn = a + gap * 0.8 * (random() - 0.5);
    plant(far * Math.sin(turn), -far * Math.cos(turn), TALL * mix(0.72, 1.12, random()) * (1 + r / 2600));
  }
  return trees;
}

const before: Scene<Shore> = {
  beats: [{id: 'both', seconds: PUSHED, label: '一条线，两边是同一面坡'}],
  words: {then: '1964'},
  sound: {
    spaces: [{from: ['both', 0], kind: 'field'}],
    layers: [{kind: 'breeze', from: ['both', 0], to: ['both', 0.98], gain: 0.45}, {kind: 'grass', from: ['both', 0], to: ['both', 0.6], gain: 0.25}],
    hits: [{kind: 'whoosh', at: ['both', 0.1], gain: 0.3, pan: 0.6}, {kind: 'thud', at: ['both', 0.2, 0.3], gain: 0.14}, {kind: 'thud', at: ['both', 0.35, 0.3], gain: 0.14}, {kind: 'whoosh', at: ['both', 0.9], gain: 0.7, pan: -0.3}],
  },
  grade: {...grades.day, exposure: 0.86, vignette: 0.1}, air: {haze: 1 / 2600, veil: 0.1, disc: 0, stars: 0, clouds: 0.45},
  createPath: timeline => ({cameraAt, lightAt: () => spring, who: girlAt(timeline)}),
  build(stage) {
    const {three} = stage, random = seededRandom(1964), sky = createSky(three, stage.noise, stage.air), who = createActor(stage, GIRL);
    const slope = createSolids(stage, {
      geometry: landMesh(stage), color: hex('#ab8b5c'), roughness: 1, gloss: 0,
      surface: /* glsl */ `
        vec2 p = vWorld.xz; float fine = length(fwidth(p)), big = texture2D(uNoise, p*.004).a, mid = texture2D(uNoise, p*.03).g, close_ = texture2D(uNoise, p*.55).b;
        albedo *= .86 + .22*mid + .2*(close_ - .5); albedo = mix(albedo, vec3(.38, .36, .17), .45*smoothstep(.42, .75, big*.6 + mid*.4));         // 沙地上一片片刚返青的草根
        vec2 lone = (p - vec2(58., -190.) + vec2(7., 1.2))/vec2(11., 3.4); albedo *= 1. - .5*smoothstep(1., .2, length(lone));                    // 那棵老树的影子，影子图照不到那么远，不画就像飘着
        // 刚栽过的坑：一行行浅浅的窝，中间的土是湿的，颜色深一点，边上一圈翻出来的新沙
        vec2 g = p/vec2(1.7, 1.45), one = floor(g + .5); vec3 d = dice(vec3(one, 4.)); vec2 o = (g - one)*vec2(1.7, 1.45) - .16*(d.xy - .5)*step(.5, length(one)); float far = length(o) + .1*(close_ - .5), show = (1. - smoothstep(.6, 1.6, fine))*step(p.y, 5.5);
        float wet = smoothstep(.36, .2, far)*show, rim = smoothstep(.3, .4, far)*smoothstep(.56, .43, far)*show;
        albedo = mix(albedo, vec3(.185, .115, .066)*(.75 + .5*close_), .82*wet); albedo *= 1. + .22*rim;
        n = normalize(n + (vec3(o.x, 0., o.y)*(1.2*smoothstep(.03, .16, far)*wet - 1.2*rim)/max(far, .05)*.3 + .25*vec3(close_ - .5, 0., mid - .5))*show);`,
    });
    slope.commit();
    const straw = createGrass(stage, {center: [0, 0, 2], near: 5, reach: 40, height: 0.12, blades: 12000, thick: 0.4, shade: 0.12, color: hex('#b7ad62'), dry: hex('#d6bf8b'), much: 0.7, soil: null, frost: 0, ground: landAt, clear: [{at: [0, 0, 0], radius: 0.45}, {at: GIRL_AT, radius: 0.34}], wind: {way: [1, 0.3], calm: 0.4, gusts: [{when: 2, strong: 0.5}, {when: 5.5, strong: 0.6}]}});
    // 苗：一根细梗，二十来根嫩绿的小枝，梢往上翘。原点那棵大一点，别的一行行排到坡上去，还有九棵插在桶里
    // 两千多棵，所以每一截都是三条边的小棍；workshop 的圆管是给近看的物件用的，拿来铺满一坡，一帧要多花几十毫秒
    const rows: [at: V3, tall: number][] = [[[0, 0, 0], 1]], EACH = 53;
    for (let j = -34; j <= 3; j += 1) for (let i = -30; i <= 30; i += 1) if (i || j) { const [x, z] = [i * 1.7, j * 1.45]; rows.push([[x + 0.1 * (random() - 0.5), landAt(x, z), z], mix(0.5, 0.75, random())]); }
    for (let i = 0; i < 9; i += 1) rows.push([[1.85 + 0.02 * i * Math.cos(i * 2.4), 0.12, -0.35 + 0.014 * i * Math.sin(i * 2.4)], mix(0.75, 0.95, random())]);
    const sprouts = createSolids(stage, {geometry: new three.CylinderGeometry(0.6, 1, 1, 3, 1, true).translate(0, 0.5, 0), count: rows.length * EACH, color: hex('#8aae3e'), roughness: 0.8, pick: i => [i % EACH ? 0 : 1, 0, 0, 0], surface: 'if (vPick.x > .5) albedo = vec3(.147, .069, .027);'});
    rows.forEach(([at, tall], n) => {
      const first = random() * 6.28, stick = (k: number, [x, y, z]: V3, long: number, thick: number, turn: number, lean: number) => sprouts.place(n * EACH + k, add(at, [x * tall, y * tall, z * tall]), [thick * tall, long * tall, thick * tall], [0, turn, -lean]);
      stick(0, [0, 0, 0], 0.5, 0.011, 0, 0.02);
      for (let i = 0; i < 26; i += 1) {
        const u = (i + 0.5) / 26, turn = first + i * 2.4, long = mix(0.15, 0.035, u) * mix(0.8, 1.2, random()), y = mix(0.12, 0.49, u);
        stick(1 + i, [0, y, 0], 0.67 * long, 0.013, turn, 1.11);
        stick(27 + i, [0.6 * long * Math.cos(turn), y + 0.3 * long, -0.6 * long * Math.sin(turn)], 0.6 * long, 0.009, turn, 0.73);
      }
    });
    sprouts.commit();
    // 坡上原来只剩一棵的老树，锹插在土里，装苗的桶
    const alone = createLarches(stage, [{at: [58, landAt(58, -190), -190], tall: 21, turn: 0.4, thick: 1.6, tone: 0.3}], {middle: 400, from: 0.2, long: 3.6, color: hex('#8c9c48'), through: [0.2, 0.26, 0.05]});
    const kit = createWorkshop(stage, {size: 1.4}), iron = skins.paint(hex('#5d6063')), handle = skins.wood(hex('#a9804f'));
    kit.within({at: [1.35, 0, 0.5], turn: [0.16, 0.5, -0.2]}, () => { kit.turned([[0.017, 0.12], [0.016, 1.12]], handle); kit.box([0.2, 0.27, 0.012], iron, {at: [0, 0.04, 0]}); kit.tube([[-0.07, 1.14, 0], [0.07, 1.14, 0]], 0.014, handle); });
    kit.turned([[0.13, 0], [0.165, 0.27], [0.15, 0.27], [0.12, 0.03]], iron, {at: [1.85, 0, -0.35]});
    const tools = kit.build({wear: 0.4, dust: 0.4});
    tools.commit();
    const solids = [sprouts, tools, ...who.parts], shadow = createShadow(stage, solids, {center: [0, 0.5, -3], reach: 15, size: 2560, soft: 0.05}), page = createPage(three);
    shadow.cover(slope, straw, ...solids);
    const tall = page.height > page.width, title = page.add(createText(three, {text: stage.words.then ?? '', size: tall ? 116 : 'big', color: [1, 1, 1], family: 'title', letters: true}), tall ? 50 : 84, tall ? 220 : 152);
    const parts = [sky, slope, straw, who, sprouts, tools, alone, shadow, page];
    return {
      objects: [sky.mesh, shadow.mesh, slope.mesh, ...straw.meshes, sprouts.mesh, tools.mesh, ...alone.parts.map(one => one.mesh), who.group, page.group],
      update(path, t) {
        who.pose(path.who(t));
        shadow.refresh();
        page.follow(path.cameraAt(t));
        title.rise((t - 0.3) / 1.2, (t - PUSHED + 1.35) / 0.45);
      },
      dispose() { for (const part of parts) part.dispose(); },
    };
  },
};

const after: Scene<Shore> = {
  beats: [{id: 'after', seconds: 8.4, label: '她拍拍树干，抬起头，镜头顺着树干升上去，看见整片林子'}],
  words: {now: '六十年后', all: '塞罕坝，一百多万亩，\n一棵一棵种出来的'},
  sound: {
    layers: [{kind: 'leaves', from: ['both', 0.2], to: ['after', 1], gain: [0.12, 0.5]}, {kind: 'valley', from: ['after', 0.2], to: ['after', 1], gain: [0.05, 0.4]}],
    hits: [{kind: 'knock', at: ['both', 0.972, 0.18], gain: 0.2}, {kind: 'knock', at: ['after', 0.052, 0.18], gain: 0.24}, {kind: 'riser', at: ['after', 0.18], gain: 0.18}],
  },
  grade: {...grades.day, exposure: 0.84, vignette: 0.1}, air: {haze: 1 / 300, veil: 0.1, disc: 0, stars: 0, clouds: 0.14},
  createPath: timeline => ({cameraAt, lightAt: autumnAt, who: grannyAt(timeline)}),
  build(stage) {
    const {three} = stage, random = seededRandom(2024), sky = createSky(three, stage.noise, stage.air), who = createActor(stage, GRANNY), tower = createWorkshop(stage, {size: 8}), gold = hex('#e0a02a'), through: V3 = [0.66, 0.36, 0.05];
    const woods = createLarches(stage, woodsAt(random), {eye: [-1, 0, 7], near: 42, long: 2.15, color: gold, through});
    const floor = createSolids(stage, {
      geometry: landMesh(stage), color: hex('#c58a35'), roughness: 1, gloss: 0,
      surface: /* glsl */ `
        vec2 p = vWorld.xz; float far = length(p); vec4 a = texture2D(uNoise, p*.045), b = texture2D(uNoise, p*.6), c = texture2D(uNoise, p*2.6);
        albedo *= .84 + .28*a.g + .3*(b.b - .5); albedo = mix(albedo, vec3(.8, .52, .13), .5*smoothstep(.4, .72, c.b*.6 + b.b*.4));             // 一层落针，深一块浅一块，都是软边
        albedo = mix(albedo, vec3(.27, .29, .08), .4*smoothstep(.45, .75, a.b*.5 + b.g*.5)); n = normalize(n + .3*vec3(b.b - .5, 0., c.b - .5)*(1. - smoothstep(20., 60., far)));
        albedo *= mix(.45, 1., smoothstep(.12, .6, far));                                                                                     // 树根边上暗一圈，树才像长在地里
        // 影子图只管跟前这一片；再远，地上照样是树冠漏下来的光，顺着太阳的方向一道一道
        vec2 way = vec2(dot(p, vec2(.985, .174)), dot(p, vec2(-.174, .985))); float spots = texture2D(uNoise, way*vec2(.018, .075)).g*.62 + texture2D(uNoise, way*vec2(.05, .16)).b*.38, top = smoothstep(900., 1250., far);
        albedo *= mix(1., mix(.26, 1.05, smoothstep(.49, .6, spots)), smoothstep(22., 31., length(p + vec2(0., 7.)))*(1. - top));
        p += vec2(15.*sin(p.y/52. + .6) + 5.*sin(p.y/19.), 12.*sin(p.x/61.));
        vec2 q = vec2(dot(p, vec2(${Math.cos(SLANT).toFixed(4)}, ${Math.sin(SLANT).toFixed(4)}))/${BLOCK[0]}., dot(p, vec2(${(-Math.sin(SLANT)).toFixed(4)}, ${Math.cos(SLANT).toFixed(4)}))/${BLOCK[1]}.); q.y += .37*floor(q.x); q = (.5 - abs(fract(q) - .5))*vec2(${BLOCK[0]}., ${BLOCK[1]}.);
        albedo *= mix(1., .4, smoothstep(5., 15., min(q.x, q.y))*smoothstep(56., 90., far));                                                   // 林子底下照不进多少光，树和树之间是暗的，才显得密
        albedo = mix(albedo, vec3(.5, .38, .17), smoothstep(5., 3.2, min(q.x, q.y))*smoothstep(56., 64., far)*(1. - top));                                   // 防火道上是浅色的干草，和 standAt 对得上
        vec4 w = texture2D(uNoise, p*.0024), stand = texture2D(uNoise, p*.0006);                                                              // 天边那道山看不出一棵一棵，只剩林子的颜色
        albedo = mix(albedo, mix(mix(vec3(.09, .065, .025), vec3(.3, .18, .05), w.b)*(.6 + .8*texture2D(uNoise, p*.017).g), vec3(.035, .055, .028), smoothstep(.5, .58, stand.g*.7 + stand.b*.3)), top); n = normalize(n + top*1.1*(w.xyz - .5));`,
    });
    floor.commit();
    // 山梁上一座瞭望塔，露出树梢十来米，给眼睛量尺寸
    const white = skins.plain(hex('#f3efe6'), 0.8), roof = skins.plain(hex('#a8321f'), 0.7), glass = skins.plain(hex('#2c3a48'), 0.3);
    tower.turned([[2.7, 0], [2.3, 22]], white, {sides: 10}); tower.box([7.4, 0.5, 7.4], white, {at: [0, 22.2, 0]}); tower.box([5.8, 2.6, 5.8], glass, {at: [0, 23.8, 0]}); tower.turned([[4.7, 25.1], [0.3, 28.6]], roof, {sides: 4, turn: [0, Math.PI / 4, 0]});
    const lookout = tower.build({wear: 0, grime: 0});
    lookout.place(0, [LOOKOUT[0], landAt(...LOOKOUT) - 0.5, LOOKOUT[1]]);
    lookout.commit();
    const fern = createGrass(stage, {center: [0, 0, 2], near: 5, reach: 24, height: 0.14, blades: 6000, thick: 0.3, shade: 0.2, color: hex('#a7a044'), dry: hex('#dba84c'), much: 0.6, soil: null, frost: 0, ground: landAt, clear: [{at: [0, 0, 0], radius: 0.5}, {at: GRANNY_AT, radius: 0.4}], wind: {way: [1, 0.3], calm: 0.25}});
    // 针叶一根根飘下来
    const bits = createSolids(stage, {geometry: new three.PlaneGeometry(0.026, 0.0045), count: 150, color: gold, through, thin: true, roughness: 1, gloss: 0}), falls = Array.from({length: 150}, () => [mix(-5, 5, random()), mix(-9, 4.6, random()), random(), mix(0.35, 0.6, random())] as const);
    const casters = [...woods.casters, ...who.parts], shadow = createShadow(stage, casters, {center: [0, 2, -7], reach: 30, size: 4096, soft: 0.05}), page = createPage(three), tall = page.height > page.width;
    const geese = createGeese(stage, {count: 13, from: tall ? [24, 54, -23] : [21, 63, -23], to: tall ? [29, 57.5, -85] : [43, 66, -85], when: [RISE[1] - 1.1, RISE[1] + 3.3]});
    shadow.cover(floor, fern, bits, lookout, ...woods.parts, ...who.parts);
    const paper: V3 = [1, 1, 1], now = stage.words.now ?? '';
    const title = page.add(createText(three, {text: tall ? `${now.slice(0, 2)}\n${now.slice(2)}` : now, size: tall ? 112 : 96, lineHeight: 1.15, color: paper, family: 'title', align: 'right', letters: true}), page.width - (tall ? 48 : 80), tall ? 220 : 152);
    const line = page.add(createText(three, {text: stage.words.all ?? '', size: tall ? 63 : 60, color: paper, family: 'title', lineHeight: 1.35}), tall ? 50 : 84, tall ? 176 : 84);
    const parts = [sky, floor, lookout, fern, bits, geese, woods, who, shadow, page];
    return {
      objects: [sky.mesh, shadow.mesh, floor.mesh, lookout.mesh, ...fern.meshes, bits.mesh, geese.mesh, ...woods.parts.map(one => one.mesh), who.group, page.group],
      update(path, t) {
        falls.forEach(([x, z, late, fast], i) => bits.place(i, [x + 0.3 * Math.sin(t * 1.3 + late * 40) - 0.2 * fast * t, 7 - ((t * fast + late * 7) % 7), z + 0.2 * Math.sin(t + late * 70)], [1, 1, 1], [t * 1.7 + late * 9, t * 1.1 + late * 5, late * 6]));
        bits.commit();
        geese.update(t);
        who.pose(path.who(t));
        shadow.refresh();
        page.follow(path.cameraAt(t));
        title.rise((t - 1.5) / 1.2, (t - RISE[0] - 0.2) / 0.5);
        line.rise((t - RISE[1] - 0.1) / 1.5);
      },
      dispose() { for (const part of parts) part.dispose(); },
    };
  },
};

export const split = (frame: Frame) => createFilm({
  title: '一条能推的线', description: '同一面坡的从前和现在，中间一条线推过去，小苗就成了大树。', frame, fonts: ['title.woff2'],
  scenes: [{scene: before}, {scene: after, enter: {split: lineAt}}],
});
export const world = split('landscape');
