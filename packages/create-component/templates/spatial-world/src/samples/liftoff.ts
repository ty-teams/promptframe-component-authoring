/**
 * 纸上起飞：绳上夹着一张旧海报，印着人头一回飞上天的那只气球。风一兜，印着的气球一瓣瓣鼓成真的，挣开夹子，提着自己那张纸飞走了；镜头跟着抬头，天上早已飞满了它的后代。
 *
 * 适合：旧报纸、课本、海报里讲的事活过来；一个念头成了真。别用：要念长段文字的地方，纸一直在动。
 *
 * 几个亮点，都能单独拿走：
 *   会鼓的纸         stage/sheet.ts。鼓几样、多高、几条缝，写在下面的 PUFFS
 *   画和鼓用同一个轮廓  poster 里的 BALLOON、CLOUDS，描边、填色、鼓起来都是它，改一处三样一起变
 *   挣开夹子的先后     LETGO：左边先松，纸斜着荡一下，右边才松
 *   斜着的光         和纸面只差二十来度，一侧亮一侧暗；旁边一棵树的影子落在纸上，气球一鼓，影子跟着弯
 */
import {cinema, studio} from '../stage/cinema';
import {blown, createSheet, jolted, type Puff} from '../stage/sheet';
import {clamp01, curve, ease, hex, mix, type V3} from '../stage/maths';
import {createSky} from '../stage/sky';
import {createShadow, createSolids} from '../stage/solids';
import {wood} from '../stage/surfaces';
import {createRig, sunAt} from '../stage/timeline';
import type {Light, Path, World} from '../stage/types';

// ------------------------------------------------------------ 可以调的
/** 纸的宽高，画里的坐标都用它；挂起来几米高 */
const [WIDE, HIGH, TALL] = [1000, 1400, 1.5];
/** 第几秒来风、第几秒开始鼓、左右两个夹子第几秒松 */
const GUST = 2.1, SWELL = 2.7, LETGO: [number, number] = [6.5, 7.2];
const PEGS: [number, number][] = [[190, 14], [810, 14]];
const [PAPER, INK, RED, GOLD, BLUE] = ['#eadfc6', '#26211d', '#a8351f', '#c98f2c', '#28415f'];
const SUN = sunAt(27, -66);

// ------------------------------------------------------------ 印在纸上的画
const [CX, CY, R] = [500, 610, 268];
/** 海报：要印的画，和哪几样会鼓。放在函数里到 build 才造，排镜头的时候没有画布 */
function poster() {
  /** 气球：上面大半个圆，往下收到炉口 */
  const outline = (k: number) => {
    const path = new Path2D(), side = (s: number) => { path.bezierCurveTo(CX + s * R * 1.0 * k, CY + R * 0.62, CX + s * R * 0.36 * k, CY + R * 1.02, CX + s * R * 0.25 * k, CY + R * 1.34); };
    path.moveTo(CX, CY - R);
    path.ellipse(CX, CY, R * k, R, 0, -Math.PI / 2, 0);
    side(1);
    return path;
  };
  const BALLOON = new Path2D();
  BALLOON.ellipse(CX, CY, R, R, 0, Math.PI, 0);
  BALLOON.bezierCurveTo(CX + R, CY + R * 0.62, CX + R * 0.36, CY + R * 1.02, CX + R * 0.25, CY + R * 1.34);
  BALLOON.lineTo(CX - R * 0.25, CY + R * 1.34);
  BALLOON.bezierCurveTo(CX - R * 0.36, CY + R * 1.02, CX - R, CY + R * 0.62, CX - R, CY);
  /** 一瓣瓣的缝 */
  const GORES = new Path2D();
  for (const k of [0.26, 0.62, 0.88]) for (const s of [-1, 1]) GORES.addPath(outline(k), new DOMMatrix([s, 0, 0, 1, s < 0 ? CX * 2 : 0, 0]));
  const cloud = (x: number, y: number, size: number, flip = 1) => {
    const path = new Path2D();
    for (const [dx, dy, r] of [[-1.05, 0.12, 0.42], [-0.42, -0.2, 0.62], [0.36, -0.06, 0.55], [0.98, 0.16, 0.36]] as const) path.addPath((() => { const one = new Path2D(); one.arc(x + dx * size * flip, y + dy * size, r * size, 0, Math.PI * 2); return one; })());
    path.rect(x - size * 1.05, y + size * 0.1, size * 2.05, size * 0.42);
    return path;
  };
  const CLOUDS = [cloud(178, 930, 92), cloud(838, 872, 80, -1)];
  const PUFFS: Puff[] = [{shape: BALLOON, tall: 250, seams: GORES, over: 0.14}, {shape: CLOUDS[0]!, tall: 62}, {shape: CLOUDS[1]!, tall: 54}];

  function draw(pen: CanvasRenderingContext2D) {
    const serif = '"Noto Serif CJK SC","Noto Serif SC",serif', write = (text: string, x: number, y: number, size: number, color = INK, spacing = 0, weight = 700) => { pen.font = `${weight} ${size}px ${serif}`; pen.fillStyle = color; pen.textAlign = 'center'; pen.letterSpacing = `${spacing}px`; pen.fillText(text, x + spacing / 2, y); };
    pen.fillStyle = PAPER;
    pen.fillRect(0, 0, WIDE, HIGH);
    pen.strokeStyle = INK;
    pen.lineWidth = 5; pen.strokeRect(38, 38, WIDE - 76, HIGH - 76);
    pen.lineWidth = 1.6; pen.strokeRect(49, 49, WIDE - 98, HIGH - 98);
    write('巴黎 · 一七八三年十一月二十一日', CX, 112, 31, INK, 6, 500);
    write('人，头一回飞上了天', CX, 212, 77, RED, 6, 900);
    // 天：一道道横线，往下越来越疏，是木刻的灰
    pen.save();
    pen.beginPath(); pen.rect(62, 262, WIDE - 124, 830); pen.clip();
    pen.strokeStyle = BLUE;
    for (let y = 264; y < 1090; y += 9) { pen.lineWidth = Math.max(0.5, 4.3 - (y - 262) / 210); pen.beginPath(); for (let x = 60; x <= 940; x += 20) pen.lineTo(x, y + 2.2 * Math.sin(x * 0.021 + y * 0.6)); pen.stroke(); }
    pen.restore();
    for (const one of CLOUDS) { pen.save(); pen.lineWidth = 9; pen.strokeStyle = INK; pen.stroke(one); pen.fillStyle = PAPER; pen.fill(one); pen.clip(one); pen.lineWidth = 1.5; for (let i = 0; i < 60; i += 1) { pen.beginPath(); pen.moveTo(60 + i * 16, 1000); pen.lineTo(110 + i * 16, 905); pen.stroke(); } pen.restore(); }
    // 气球：蓝的一瓣、金的一瓣，腰上一道红，画着太阳脸
    pen.save();
    pen.clip(BALLOON);
    pen.fillStyle = BLUE; pen.fillRect(0, 300, WIDE, 760);
    pen.fillStyle = GOLD;
    for (const s of [-1, 1]) for (const [a, b] of [[0.26, 0.62], [0.88, 1.01]] as const) { const band = new Path2D(), flip = new DOMMatrix([s, 0, 0, 1, s < 0 ? CX * 2 : 0, 0]); band.addPath(outline(b), flip); pen.save(); const between = new Path2D(); between.addPath(outline(b)); between.lineTo(CX, CY + R * 1.34); between.closePath(); const inner = new Path2D(); inner.addPath(outline(a)); inner.lineTo(CX, CY + R * 1.34); inner.closePath(); const both = new Path2D(); both.addPath(between, flip); both.addPath(inner, flip); pen.fill(both, 'evenodd'); pen.restore(); }
    const belt = (y: number, tall: number, color: string) => { pen.fillStyle = color; pen.beginPath(); pen.ellipse(CX, y, R * 1.15, 40, 0, 0, Math.PI); pen.lineTo(CX - R * 1.15, y + tall); pen.ellipse(CX, y + tall, R * 1.15, 40, 0, Math.PI, 0, true); pen.fill(); };
    belt(CY - 168, 26, RED); belt(CY + 96, 62, RED); belt(CY + 88, 6, GOLD); belt(CY + 160, 6, GOLD);
    for (let i = -5; i <= 5; i += 1) { const x = CX + Math.sin(i * 0.29) * R, y = CY + 131 + 40 * Math.sqrt(Math.max(0, 1 - ((x - CX) / (R * 1.15)) ** 2)); pen.fillStyle = GOLD; pen.beginPath(); pen.arc(x, y, 12 * Math.cos(i * 0.27), 0, Math.PI * 2); pen.fill(); }
    // 太阳
    pen.fillStyle = GOLD; pen.strokeStyle = INK; pen.lineWidth = 3;
    pen.beginPath(); for (let i = 0; i < 48; i += 1) { const a = (i / 48) * Math.PI * 2, r = i % 2 ? 66 : i % 4 ? 96 : 116; pen.lineTo(CX + Math.cos(a) * r, CY - 28 + Math.sin(a) * r); } pen.closePath(); pen.fill(); pen.stroke();
    pen.beginPath(); pen.arc(CX, CY - 28, 58, 0, Math.PI * 2); pen.fill(); pen.stroke();
    pen.lineWidth = 3.4;
    for (const s of [-1, 1]) { pen.beginPath(); pen.arc(CX + s * 21, CY - 38, 9, Math.PI * 1.1, Math.PI * 1.9); pen.stroke(); }
    pen.beginPath(); pen.moveTo(CX, CY - 34); pen.lineTo(CX - 5, CY - 14); pen.lineTo(CX + 4, CY - 14); pen.stroke();
    pen.beginPath(); pen.arc(CX, CY - 18, 22, Math.PI * 0.2, Math.PI * 0.8); pen.stroke();
    // 右边、底下的影线，一刀一刀刻出来的
    pen.lineWidth = 2.2; pen.strokeStyle = INK;
    for (let i = 0; i < 60; i += 1) { const y = CY - R + i * 12; pen.beginPath(); pen.moveTo(CX + R * 1.05, y); pen.quadraticCurveTo(CX + R * 0.72, y + 26, CX + R * (0.5 - 0.28 * Math.min(1, i / 48)), y + 30); pen.stroke(); }
    pen.restore();
    pen.strokeStyle = INK;
    pen.lineWidth = 3; pen.stroke(GORES);
    pen.lineWidth = 7; pen.stroke(BALLOON);
    // 炉口、吊篮、两个人
    const low = CY + R * 1.34;
    pen.lineWidth = 2.4;
    for (const x of [-60, -30, 0, 30, 60]) { pen.beginPath(); pen.moveTo(CX + x, low); pen.lineTo(CX + x * 1.35, low + 62); pen.stroke(); }
    pen.fillStyle = RED; pen.fillRect(CX - 88, low + 60, 176, 40); pen.lineWidth = 4; pen.strokeRect(CX - 88, low + 60, 176, 40);
    pen.lineWidth = 2; for (let x = -76; x < 84; x += 15) { pen.beginPath(); pen.arc(CX + x, low + 62, 7.5, 0, Math.PI); pen.stroke(); }
    pen.fillStyle = INK;
    for (const [x, s] of [[-58, 1], [58, -1]] as const) { pen.beginPath(); pen.arc(CX + x, low + 27, 9, 0, 7); pen.fill(); pen.fillRect(CX + x - 9, low + 36, 18, 26); pen.fillRect(CX + x - 15, low + 17, 30, 4); pen.fillRect(CX + x - 8, low + 8, 16, 11); pen.lineWidth = 5; pen.beginPath(); pen.moveTo(CX + x, low + 42); pen.lineTo(CX + x - s * 30, low + 24); pen.stroke(); }
    // 底下的城：屋顶、烟囱、教堂，仰头看的人
    const roofs = [62, 84, 58, 96, 70, 120, 64, 88, 74, 60, 104, 66, 90, 58, 80, 70]; pen.beginPath(); pen.moveTo(62, 1190);
    roofs.forEach((h, i) => { const x = 62 + i * 54.8, y = 1190 - h * 0.95; pen.lineTo(x, y); if (i % 3 === 1) { pen.lineTo(x + 8, y); pen.lineTo(x + 8, y - 26); pen.lineTo(x + 18, y - 26); pen.lineTo(x + 18, y - 4); } pen.lineTo(x + 27, y - 22); pen.lineTo(x + 54, y); });
    pen.lineTo(938, 1190); pen.closePath(); pen.fill();
    for (const x of [262, 306]) pen.fillRect(x, 1040, 30, 150);
    pen.fillStyle = PAPER; for (let i = 0; i < 90; i += 1) pen.fillRect(78 + (i * 37) % 850, 1128 + ((i * 53) % 52), 5, 8);
    pen.fillStyle = INK; pen.fillRect(62, 1190, 876, 5);
    write('飞了二十五分钟，落在九公里外', CX, 1262, 41, INK, 5, 700);
    write('驾驶者  罗齐埃 与 达尔朗德侯爵', CX, 1318, 25, INK, 4, 500);
  }
  return {draw, puffs: PUFFS};
}

// ------------------------------------------------------------ 光、镜头、纸怎么飞
const air = {haze: 1 / 300, veil: 0.5, disc: 0, stars: 0, thick: 300};
const light: Light = {sun: SUN, sunColor: [7.4, 5.3, 3], zenith: [0.085, 0.145, 0.27], horizon: [0.56, 0.47, 0.4], glow: [0.4, 0.24, 0.1], fog: 0, bounce: [0.2, 0.17, 0.14], gobo: {by: 'leaves', size: 0.15, much: 0.75, soft: 0.4}};
const HANG: V3 = [0, 0, 0];
/** 天上那一片：往右多少度、抬头多少度、多远、多大 */
const FLEET: [way: number, lift: number, far: number, size: number][] = [[58, 21, 30, 3.1], [2, 30, 38, 3.2], [36, 12, 62, 3.6], [14, 15, 78, 3.4], [47, 33, 55, 3.4], [66, 38, 44, 3], [22, 44, 60, 3.6], [73, 14, 80, 3.8], [-6, 13, 96, 3.6], [28, 24, 120, 4], [52, 11, 130, 4], [8, 23, 140, 4.2], [40, 20, 170, 4.4], [64, 27, 150, 4.2], [18, 9, 190, 4.4], [-12, 25, 160, 4.2], [57, 7, 210, 4.6], [33, 7, 230, 4.6], [45, 45, 100, 3.6], [78, 25, 120, 4]];
type Flying = {at: V3; turn: V3; free: number};
type Liftoff = Path & {flying: (t: number) => Flying};

export const world: World<Liftoff> = {
  story: {
    title: '纸上起飞', description: '绳上一张旧海报，印着的气球鼓成真的，挣开夹子，提着纸飞走了。',
    beats: [{id: 'read', seconds: 2.7, label: '一张旧海报，风来了'}, {id: 'swell', seconds: 3.8, label: '印着的气球鼓成真的'}, {id: 'rise', seconds: 4.3, label: '挣开夹子，提着纸飞走'}],
    words: {}, narration: [],
    sound: {
      spaces: [{from: ['read', 0], kind: 'field'}],
      layers: [   // 真录音整条打底：风，和纸在风里扑扇。来风以后响起来，鼓的时候绷住了小一点，松了夹子又大起来
        {kind: 'breeze', from: ['read', 0], to: ['rise', 1], gain: [0.45, 0.9]}, {kind: 'wind', from: ['read', 0.6], to: ['rise', 1], gain: [0.1, 0.4]},
        {kind: 'flutter', from: ['read', 0.76], to: ['swell', 0.4], gain: [0.9, 0.45]}, {kind: 'flutter', from: ['swell', 0.15], to: ['rise', 0.12], gain: [0.25, 0.6]}, {kind: 'flutter', from: ['swell', 0.96], to: ['rise', 1], gain: [1.1, 0.3]}, {kind: 'birds', from: ['rise', 0.35], to: ['rise', 1], gain: [0.1, 0.4]},
      ],
      hits: [{kind: 'whoosh', at: ['read', 0.9], gain: 0.45}, {kind: 'whoosh', at: ['swell', 0.1], gain: 0.7}, {kind: 'fold', at: ['swell', 0.13], gain: 0.6}, {kind: 'fold', at: ['swell', 0.27], gain: 0.35}, {kind: 'creak', at: ['swell', 0.8], gain: 0.3, size: 0.4}, {kind: 'peg', at: ['rise', 0], gain: 0.8}, {kind: 'peg', at: ['rise', 0, LETGO[1] - LETGO[0]], gain: 0.9}, {kind: 'whoosh', at: ['rise', 0.3], gain: 0.6}],
      sprinkles: [], pads: [{from: ['swell', 0], to: ['rise', 1], notes: [146.8, 220, 293.7, 440], gain: 0.55}],
    },
  },
  air,
  look: cinema({grade: {...studio, contrast: 1.12, bloomFrom: 1.3, bloom: 0.24, vignette: 0.24, saturation: 1.04, exposure: 1.1}, air}),
  createPath(timeline) {
    const up = curve([LETGO[1] - 0.1, LETGO[1] + 0.8, LETGO[1] + 1.8, LETGO[1] + 3, LETGO[1] + 4], [0, 0.3, 1.05, 2, 2.75]), rig = createRig(timeline, [
      {beat: 'read', at: 0, eye: [0.14, 0.3, 1.35], look: [0.02, 0.3, 0], fov: 38},
      {beat: 'read', at: 1, eye: [0.04, 0.08, 2.25], look: [0, 0.02, 0], fov: 38},
      {beat: 'swell', at: 0.3, eye: [-0.3, 0.04, 1.72], look: [0, 0.05, 0], fov: 38},
      {beat: 'swell', at: 1, eye: [-1.34, -0.16, 1.12], look: [0.02, 0.06, 0.1], fov: 38},
      {beat: 'rise', at: 1, eye: [-1.5, 0.75, 2.5], look: [0.55, 2.35, -0.6], fov: 54},
    ]);
    return {
      timeline, lightAt: () => light, cameraAt: t => ({...rig(t), up: [0, 1, 0]}),
      flying(t) {
        const swing = ease(LETGO[0], LETGO[0] + 0.5, t) * (1 - ease(LETGO[1], LETGO[1] + 1.4, t)), free = ease(LETGO[1], LETGO[1] + 0.7, t), high = up(Math.max(t, LETGO[1] - 0.1)), s = Math.max(0, t - LETGO[1]);
        return {free, at: [HANG[0] + 0.16 * high, HANG[1] + high - 0.03 * swing, HANG[2] - 0.1 * high], turn: [-0.2 * free * Math.sin(Math.min(s * 1.3, 1.6)), -0.12 * free + 0.1 * Math.sin(s * 0.9) * free, -0.16 * swing * (1 + 0.25 * Math.sin((t - LETGO[0]) * 9)) + 0.05 * free * Math.sin(s * 1.6)]};
      },
    };
  },
  build(stage) {
    const {three} = stage, sheet = createSheet(stage, {size: [WIDE, HIGH], ...poster(), pins: PEGS, sun: SUN, reach: 1.5, through: 0.95}), sky = createSky(three, stage.noise, stage.air);
    // 绳子和两个木夹子。夹子松开以后张着嘴在绳上晃
    const sag = (x: number) => TALL / 2 + 0.012 + 0.018 * x * x, rope = new three.CatmullRomCurve3(Array.from({length: 49}, (_, i) => { const x = -12 + i * 0.5; return new three.Vector3(x, sag(x), -0.006); }));
    const cord = createSolids(stage, {geometry: new three.TubeGeometry(rope, 700, 0.0055, 8), color: hex('#8d7b5e'), roughness: 0.95, surface: 'albedo *= .6 + .5*stripe(vLocal.x*70. + vLocal.y*60. + vLocal.z*60., .45);'});
    const jaw = new three.Shape([[-0.011, -0.05], [0.011, -0.05], [0.013, 0.02], [0.009, 0.055], [-0.009, 0.055], [-0.013, 0.02]].map(([x, y]) => new three.Vector2(x, y)));
    const pegs = createSolids(stage, {geometry: new three.ExtrudeGeometry(jaw, {depth: 0.012, bevelEnabled: true, bevelSize: 0.002, bevelThickness: 0.002, bevelSegments: 2}), count: PEGS.length * 2, ...wood({color: hex('#b98c55'), scale: 6})});
    const springs = createSolids(stage, {geometry: new three.TorusGeometry(0.011, 0.003, 8, 20).rotateY(Math.PI / 2), count: PEGS.length, color: hex('#8a8d90'), metal: 1, roughness: 0.35});
    // 远处的屋顶：一片灰蓝，只在底下露一点，让人知道这是楼顶上
    const HOUSES = 84, walls = createSolids(stage, {
      geometry: new three.BoxGeometry(1, 1, 1), count: HOUSES, color: hex('#a3957f'), roughness: 0.95,
      surface: /* glsl */ `{ vec3 face = abs(vOwnN); vec2 q = vec2(face.x > .5 ? vWorld.z : vWorld.x, vWorld.y)/vec2(1.5, 2.3); vec2 f = abs(fract(q) - .5); float window = step(f.x, .17)*step(f.y, .3)*step(face.y, .5); albedo *= .7 + .45*vPick.x; albedo = mix(albedo, vec3(.045, .055, .07), window*.85); rough = mix(rough, .25, window); }`,
    });
    const roofs = createSolids(stage, {geometry: new three.CylinderGeometry(0.5, 0.7072, 1, 4, 1).rotateY(Math.PI / 4), count: HOUSES, color: hex('#59636c'), roughness: 0.6, surface: 'albedo *= .6 + .6*vPick.x; albedo = mix(albedo, vec3(.19, .085, .05), step(.8, vPick.y)); albedo *= .82 + .22*noiseOn(vWorld*.7, n).g;'});
    const chimneys = createSolids(stage, {geometry: new three.BoxGeometry(1, 1, 1), count: HOUSES * 2, color: hex('#7a5644'), roughness: 0.95, surface: 'albedo *= .5 + .7*vPick.x;'});
    for (let i = 0; i < HOUSES; i += 1) {
      const row = Math.floor(i / 14), wide = 8.5 + 3 * Math.sin(i * 2.7), x = (i % 14 - 6.5) * (10.5 + row * 3.4) + 4 * Math.sin(i * 7.3), z = -34 - row * 21 + 5 * Math.sin(i * 3.1), top = -11.5 + 2.4 * Math.sin(i * 5.7) + row * 1.15, turn = 0.16 * Math.sin(i * 1.9);
      walls.place(i, [x, top - 12, z], [wide, 24, 9], [0, turn, 0]);
      roofs.place(i, [x, top + 1.3, z], [wide * 1.03, 2.6, 9.3], [0, turn, 0]);
      for (const s of [0, 1]) chimneys.place(i * 2 + s, [x + (s - 0.5) * wide * 0.72, top + 2.7, z + 1.5 * Math.sin(i + s)], [0.7, 2.2 + 0.7 * Math.sin(i * 2.2 + s), 1.6], [0, turn, 0]);
    }
    for (const one of [cord, springs, walls, roofs, chimneys]) one.commit();
    // 后来的那些：一片远远近近的气球，先藏在屋顶后面、画面上头，纸一飞起来就全露出来
    const skin = new three.LatheGeometry(new three.SplineCurve([[0.16, -1.42], [0.34, -1.12], [0.72, -0.6], [0.97, -0.12], [0.98, 0.3], [0.74, 0.74], [0.36, 0.98], [0.001, 1.04]].map(([x, y]) => new three.Vector2(x, y))).getPoints(40), 48);
    const balloons = createSolids(stage, {geometry: skin, count: FLEET.length, thin: true, through: [0.1, 0.07, 0.035], color: [0.6, 0.4, 0.2], roughness: 0.75, surface: /* glsl */ `{
      float turn = atan(vLocal.z, vLocal.x)/6.2832*16., rib = abs(fract(turn) - .5); vec3 a = mix(vec3(.40, .20, .032), vec3(.34, .045, .02), step(.55, vPick.x)), b = mix(vec3(.028, .062, .125), vec3(.36, .31, .23), step(.5, vPick.y));
      albedo = mix(a, b, step(.5, fract(turn*.5))); albedo = mix(albedo, mix(b, a, step(.4, vPick.z)), step(abs(vLocal.y + .28 + .3*vPick.z), .11)); albedo *= .72 + .28*smoothstep(0., .12, .5 - rib);
    }`});
    const baskets = createSolids(stage, {geometry: new three.BoxGeometry(0.3, 0.2, 0.3), count: FLEET.length, color: [0.13, 0.075, 0.035], roughness: 0.95});
    const shadow = createShadow(stage, [pegs, cord], {center: [0, 0.4, 0], reach: 1.6, size: 1024, soft: 0.02});
    shadow.cover(pegs, cord);
    return {
      objects: [shadow.mesh, sky.mesh, walls.mesh, roofs.mesh, chimneys.mesh, balloons.mesh, baskets.mesh, cord.mesh, pegs.mesh, springs.mesh, ...sheet.objects],
      update(path, t) {
        const {at, turn, free} = path.flying(t), gust = ease(GUST, GUST + 0.7, t), after = 1 - 0.45 * ease(SWELL + 0.6, SWELL + 2, t), pulled = ease(LETGO[0] - 0.7, LETGO[0], t) * (1 - free);
        sheet.put(at, TALL, turn);
        sheet.blow(t, {
          wind: mix(0.12, 0.6, gust * after) + 0.12 * pulled + 0.25 * free, belly: (0.2 * gust * after + 0.05 * pulled) * (1 - free),
          corners: [mix(0.25, 1.35 + 0.5 * Math.sin(t * 5.1), gust) * (1 - 0.35 * free), mix(0.1, 0.95 + 0.6 * Math.sin(t * 6.3 + 1), gust), -0.55 * ease(LETGO[0], LETGO[0] + 0.4, t) * (1 + 0.3 * Math.sin(t * 7)), -0.5 * free * (1 + 0.3 * Math.sin(t * 6.1 + 2))],
          puffs: [1.05, 0.6, 0.6].map((takes, i) => blown(t - SWELL - [0, 0.55, 0.8][i]!, takes) * (1 + 0.05 * Math.sin(t * 1.7 - i))), free,
          shake: 0.75 * jolted(t - GUST) + 0.4 * jolted(t - SWELL - 0.25) + 0.8 * jolted(t - LETGO[0]) + 0.6 * jolted(t - LETGO[1]),
        });
        PEGS.forEach(([x, y], i) => {
          const s = t - LETGO[i]!, open = s < 0 ? 0 : clamp01(s / 0.05), sway = s < 0 ? 0.02 * Math.sin(t * 2 + i) : 0.5 * Math.exp(-s * 1.7) * Math.sin(s * 13) + 0.05 * Math.sin(t * 2.4 + i), px = ((x / WIDE - 0.5) * WIDE * TALL) / HIGH, py = TALL / 2 - (y / HIGH) * TALL;
          pegs.place(i * 2, [px, py, 0.003 + 0.004 * open], [1, 1, 1], [sway + 0.16 * open, 0, 0.04 * (i ? 1 : -1)]);
          pegs.place(i * 2 + 1, [px, py, -0.018 - 0.004 * open], [1, 1, 1], [sway - 0.16 * open, 0, 0.04 * (i ? 1 : -1)]);
          springs.place(i, [px, py + 0.012, 0], [1, 1, 1], [sway, 0, 0]);
        });
        FLEET.forEach(([way, lift, far, size], i) => {
          const a = (way * Math.PI) / 180, high = far * Math.tan((lift * Math.PI) / 180), rise = lift > 27 ? 0 : 1 - ease(LETGO[1] - 1.2 + 0.05 * i, LETGO[1] + 4.4, t), y = high - rise * (high + 14 + far * 0.24) + 0.3 * (t - 9), x = Math.sin(a) * far + 0.35 * (t - 9), z = -Math.cos(a) * far, sway = 0.03 * Math.sin(t * 0.8 + i * 2);
          balloons.place(i, [x, y, z], [size, size, size], [sway, i, sway]);
          baskets.place(i, [x, y - size * 1.75, z], [size, size, size], [sway, i, sway]);
        });
        for (const one of [pegs, springs, balloons, baskets]) one.commit();
        shadow.refresh();
      },
      dispose() { for (const part of [sheet, sky, cord, pegs, springs, walls, roofs, chimneys, balloons, baskets, shadow]) part.dispose(); },
    };
  },
};
