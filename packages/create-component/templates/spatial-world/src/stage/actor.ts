/**
 * 会动的黏土小人。写一张动作表，他就会看、伸手、拿东西、坐下、站起来、走路、变表情。中景和全景用它；凑近拍手用 hand.ts。
 *
 *   const MUM: ActorLook = {height: 1.1, hair: 'bun', wear: 'skirt', top: wool({color: hex('#4f7a6b')})};
 *
 *   // createPath 里：每一行是“从这一刻起做什么”。快慢自己按自然来，没写的列接着上一行；第一行是开场的样子
 *   const boy = createActing(timeline, BOY, [
 *     {beat: 'wait', at: 0, sit: [0, 0.2, 0], turn: 30, look: CUP, left: {to: CUP}},
 *     {beat: 'hear', at: 0.1, look: t => mum.head(t), mood: 'surprised'},
 *     {beat: 'rise', at: 0, right: {to: CUP, take: 'cup'}, mood: 'happy'},
 *     {beat: 'walk', at: 0, go: [0.5, 0, 0.2]},                      // 坐着的话会先站起来
 *     {beat: 'give', at: 0, right: {to: [0.7, 0.6, 0.2]}},
 *   ]);
 *   // build 里：body.group 放进 objects，...body.parts 交给影子的 casters 和 cover
 *   const body = createActor(stage, BOY);
 *   cup.mesh.matrixAutoUpdate = false;                                 // 会被拿起来的东西都要写这一句
 *   // update 里
 *   body.pose(path.boy(t));
 *   carry(stage, 'cup', CUP, [[body, path.boy], [mumBody, path.mum]])(t, cup.mesh.matrix);   // 谁 take 了就跟谁的手走
 *
 * 动作表的列（位置都是世界里的 [x, y, z]，角度是度）：
 *   go     走到哪。脚一步一步踩实，不打滑
 *   turn   朝哪：0 是朝 +z，90 是朝 +x；也可以给一个点
 *   sit    凳面中心在哪，自己走过去坐下；false 是站起来
 *   squat  true 是蹲下，false 是站起来。捡地上的东西先蹲再伸手；要走之前先站起来
 *   look   看哪个点，会动的写成 t => 点；'ahead' 是看正前方。眼睛先到，头跟上，上身最后跟一点
 *   left / right   小人自己的左手、右手，'rest' 是放下（坐着就搭在腿上）：
 *            to     伸到哪；near 是相对自己胸口的 [左, 上, 前]，以身高为 1，手势用它
 *            hand   grip 握（东西一直竖着，to 就给它的中心，thick 是它的半径）、flat 掌心朝下按着、up 掌心朝上托着、
 *                   front 掌心朝前（招手）、self 掌心朝自己、point 朝 to 那边指过去、loose 松着。不写时 to 是 grip，near 是 loose
 *            take / drop   手到了那里就拿起、放下这个名字的东西；别人 take 就是接过去
 *   mood   calm、happy、worried、surprised，或者自己写几个数（见 actorface.ts 的 Face），中间平滑过渡
 *   bend   上身往前弯多少；tilt 头往右歪多少；nod: 'yes' 点头，'no' 摇头
 *   takes  这一行的走、坐、伸手、弯腰用几秒，不写就按自然的快慢
 *
 * 呼吸、重心、眨眼、够不着时探身都自带，不用写。只由时间决定，从哪一帧开始画都一样。
 * 摆景时，凳子前面留出他身高的三分之一放腿和脚；两个人面对面递东西，隔开半个身高左右；蹲下捡的东西放在脚前身高的五分之一处。手没碰到就拿，东西会飘在手外面。
 * 切到手的特写用 createHand，skin 和 sleeve 写成一样的颜色就接得上。
 */
import type * as THREE from 'three';
import {BONE, sculptBody, shapeOf, type Hair, type Shape, type Wear} from './actorbody';
import {FACE_BONE, figureOf, measureOf, wholeOf, type Build, type Frame, type Outfit} from './figurebody';
import {bead, eyebrow, felt, hatted, horn, flesh, leather, locks, plain, strands, vinyl, HEMLINE, RIBS} from './figurelook';
import {CUTS} from './figurestrands';
import type {Hat} from './figurehat';
import {FACE, RAISED, skinTone, wool, type Face, type Mood} from './actorface';
import {createActing, type Acting} from './actormoves';
import {createSkeleton, type Stance} from './actorrig';
import {createCarry} from './hand';
import {hex, mix3, scale, type V3} from './maths';
import {createMatter, type Matter} from './solids';
import {clay} from './surfaces';
import type {Stage, When} from './types';

type Cloth = Partial<Omit<Matter, 'geometry'>>;
export type ActorLook = {
  /** 哪套身体：real 写实微缩，toy 三头身。不写是黏土小人。选人用 figure.ts 的 person，不用自己写 */
  build?: Build;
  /** 站着多高（不算头发），世界里的单位，不写是 1 */
  height?: number;
  /** 几头身，2.8 到 6，不写是 3.4。越小越像小孩 */
  heads?: number;
  /** 胖瘦，1 是正常 */
  stout?: number;
  /** 体型的细处：肩、腰、胯宽几倍，驼背几度。只有 build 写了才管用，figure.ts 里已经配好几种 */
  frame?: Frame;
  /** 穿哪身：sweater 毛衣、jacket 敞开的夹克、cardigan 开衫、dungarees 背带裤、coat 大褂。也要 build 写了才管用 */
  outfit?: Outfit;
  /** 夹克、开衫里面那件的颜色 */
  under?: V3;
  /** 帽子：helmet 钢盔、hardhat 安全帽、straw 草帽、cap 鸭舌帽；圆框眼镜 */
  hat?: Hat; hatColor?: V3; glasses?: boolean;
  /** 全身换成光滑的软胶，像搪胶公仔 */
  vinyl?: boolean;
  hair?: Hair;
  hairColor?: V3;
  /** 白头发占几成，0 到 1，两鬓先白；头发多长，0.8 到 1.4，1 是平常。crop、combed、lob、tied 这四款才有 */
  grey?: number;
  long?: number;
  skin?: V3;
  /** 眼珠的颜色 */
  iris?: V3;
  /** 毛衣加裤子、毛衣加长裙、交领长袍 */
  wear?: Wear;
  /** 上衣（长袍是整件）、裤子或裙子、鞋。直接用 wool({color}) 或 surfaces.ts 的料子 */
  top?: Cloth;
  pants?: Cloth;
  shoes?: Cloth;
  /** 长袍领子和腰带的颜色；开衫、背带裤的扣子 */
  trim?: V3;
};
/** 一个点，会动的就写成时间的函数 */
export type Spot = V3 | ((t: number) => V3);
export type Reach = {
  to?: Spot; near?: Spot;
  hand?: 'grip' | 'flat' | 'up' | 'front' | 'self' | 'point' | 'loose';
  thick?: number;
  /** 四指弯多少度，不写按手势来 */
  curl?: number;
  take?: string; drop?: string;
};
export type ActorKey = When & {
  takes?: number;
  go?: V3; turn?: number | V3; sit?: V3 | false; squat?: boolean;
  look?: Spot | 'ahead';
  left?: Reach | 'rest'; right?: Reach | 'rest';
  mood?: Mood | Partial<Face>;
  bend?: number; tilt?: number; nod?: 'yes' | 'no';
};

export function createActor(stage: Stage, look: ActorLook = {}): Actor {
  const {three} = stage;
  const shape = shapeOf(look);
  if (shape.build) return createFigure(stage, look, {...shape, build: shape.build});
  const {measure: m, shapes} = sculptBody(three, shape);
  const tall = look.height ?? 1;
  const robe = shape.wear === 'robe';
  const [skin, hairColor, trim] = [look.skin ?? hex('#cf9069'), look.hairColor ?? hex('#3a2418'), look.trim ?? hex('#3b2a24')];
  const bones = Array.from({length: BONE.total}, () => Object.assign(new three.Bone(), {matrixAutoUpdate: false}));
  const skeleton = new three.Skeleton(bones, bones.map(() => new three.Matrix4()));
  const group = new three.Group();
  group.matrixAutoUpdate = false;
  group.add(...bones);

  const own = {uInner: {value: new three.Matrix4()}};
  const piece = (geometry: THREE.BufferGeometry, matter: Omit<Matter, 'geometry'>) => {
    const {material, depth, uniforms} = createMatter(stage, {...matter, geometry, model: {USE_MODEL: ''}, uniforms: {...own, ...matter.uniforms}});
    const mesh: THREE.SkinnedMesh<THREE.BufferGeometry, THREE.Material> = new three.SkinnedMesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.userData.depth = depth;
    mesh.bind(skeleton, new three.Matrix4());
    group.add(mesh);
    return {mesh, uniforms, dispose() { geometry.dispose(); material.dispose(); depth.dispose(); }};
  };
  const cloth = (color: string, more?: Cloth): Omit<Matter, 'geometry'> => ({...wool({color: hex(color), scale: 3.2}), ...more});
  const top = cloth('#b8622f', look.top);
  const face = {
    uSkull: {value: new three.Vector4(...m.skull, m.R)}, uBrowColor: {value: new three.Vector3(...scale(hairColor, 0.75))}, uIris: {value: new three.Vector3(...(look.iris ?? hex('#6b3d1f')))},
    uGaze: {value: new three.Vector2()}, uLid: {value: new three.Vector2()}, uBrow: {value: new three.Vector4()}, uMouth: {value: new three.Vector4()},
  };
  // 毛衣的袖口、下摆、领口有罗纹；长袍的领子和腰带换一个颜色，领口里露出一点中衣
  const edges = robe
    ? `{ float band = smoothstep(1.08, .92, vUvs.x), under = smoothstep(.35, .65, vUvs.y)*(1. - band); albedo = mix(mix(albedo, vec3(.62, .55, .44)*(.85 + .3*ownNoise(9.).b), under), vec3(${trim.map(c => c.toFixed(4)).join()})*(.8 + .4*ownNoise(9.).b), band); }`
    : '{ n = ribbed(n, vUvs.x*16., clamp(vUvs.y, 0., 1.)*.0016*vUnit); n = ribbed(n, vUvs.x*42., clamp(vUvs.y - 1., 0., 1.)*.0016*vUnit); }';
  const parts = [
    piece(shapes.top, {...top, declare: `${RAISED}${top.declare ?? ''}`, surface: `${top.surface ?? ''}${edges}`}),
    piece(shapes.pants, robe && !look.pants ? top : cloth('#3c4a5e', look.pants)),
    piece(shapes.shoes, {...clay({color: hex('#5b3a28'), scale: 4}), ...look.shoes}),
    piece(shapes.hands, {...skinTone(skin), deep: 0.02 * tall, surface: '{ vec4 g = ownNoise(3.2); albedo *= .88 + .24*g.r; n = ownBump(ownBump(n, 5., .002), 20., .0003); }'}),
    piece(shapes.head, {...skinTone(skin), deep: 0.03 * tall, ...FACE, uniforms: face}),
    ...(shapes.hair ? [piece(shapes.hair, {color: hairColor, roughness: 0.74, surface: '{ vec4 g = ownNoise(3.); albedo *= .8 + .45*g.r; rough -= .15*g.g; n = ownBump(ownBump(n, 5., .003), 22., .0005); }'})] : []),
  ];

  const solve = createSkeleton(three, m, shape.wear !== 'pants');
  const [place, one, back, spin] = [new three.Vector3(), new three.Vector3(), new three.Matrix4(), new three.Quaternion()];
  const root = ({at, turn}: Stance, matrix: THREE.Matrix4) => matrix.compose(place.set(...at), spin.setFromAxisAngle(one.set(0, 1, 0), (turn * Math.PI) / 180), one.set(tall, tall, tall));
  return {
    group, parts,
    pose(stance: Stance) {
      root(stance, group.matrix);
      group.matrixWorldNeedsUpdate = true;
      solve(stance, (index, from, to, turn, size = [1, 1, 1]) => { bones[index]!.matrix.compose(place.set(...to), turn, one.set(...size)).multiply(back.makeTranslation(-from[0], -from[1], -from[2])); });
      const {gaze, blink, face: {rise, slant, wide, squint, mouth}} = stance;
      face.uGaze.value.set(...gaze);
      face.uLid.value.set(blink, blink);
      face.uBrow.value.set(rise, slant, wide, squint);
      face.uMouth.value.set(...mouth);
    },
    /** 左手（0）或右手（1）的掌心在世界里的哪、手指和掌心朝哪 */
    palm(stance: Stance, side: 0 | 1) {
      const {to, fingers, palm} = solve(stance)[side]!;
      const world = root(stance, new three.Matrix4());
      const way = (p: V3) => new three.Vector3(...p).transformDirection(world).toArray() as V3;
      return {to: new three.Vector3(...to).applyMatrix4(world).toArray() as V3, fingers: way(fingers), palm: way(palm)};
    },
    dispose() { for (const part of parts) part.dispose(); skeleton.dispose(); },
  };
}
export type Actor = {
  group: THREE.Group; parts: {mesh: THREE.Mesh<THREE.BufferGeometry, THREE.Material>; uniforms: Record<string, {value: unknown}>; dispose(): void}[];
  /** 远处的人换成简单的一档，省时间；近了换回来。成群时用 createCrowd 自动换。黏土小人没有 */
  far?(yes: boolean): void;
  pose(stance: Stance): void; palm(stance: Stance, side: 0 | 1): {to: V3; fingers: V3; palm: V3}; dispose(): void;
};

/** 写实和三头身的身体。骨架、动作和黏土小人一样，只是皮、料子和五官不同 */
function createFigure(stage: Stage, look: ActorLook, shape: Shape & {build: Build}): Actor {
  const {three} = stage;
  const m = measureOf(shape);
  const {shapes, eyes, brows} = figureOf(three, shape);
  const tall = look.height ?? 1;
  const real = shape.build === 'real';
  const [skin, hairColor] = [look.skin ?? hex(real ? '#db9760' : '#f3a164'), look.hairColor ?? hex(real ? '#574234' : '#4a382e')];
  const young = look.frame?.young ?? 0, browColor = mix3(hairColor, skin, 0.4 * young); // 小孩眉毛淡、眼睛大
  const bones = Array.from({length: FACE_BONE.total}, () => Object.assign(new three.Bone(), {matrixAutoUpdate: false}));
  const skeleton = new three.Skeleton(bones, bones.map(() => new three.Matrix4()));
  const group = new three.Group();
  group.matrixAutoUpdate = false;
  group.add(...bones);
  const own = {uInner: {value: new three.Matrix4()}};
  const piece = (geometry: THREE.BufferGeometry, matter: Omit<Matter, 'geometry'>) => {
    const {material, depth, uniforms} = createMatter(stage, {...matter, geometry, model: {USE_MODEL: ''}, uniforms: {...own, ...matter.uniforms}});
    const mesh: THREE.SkinnedMesh<THREE.BufferGeometry, THREE.Material> = new three.SkinnedMesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.userData.depth = depth;
    mesh.bind(skeleton, new three.Matrix4());
    group.add(mesh);
    return {mesh, uniforms, dispose() { geometry.dispose(); material.dispose(); depth.dispose(); }};
  };
  const hatColor = look.hatColor ?? hex('#5b5a48');
  const [topColor, pantsColor] = [look.top?.color ?? hex(real ? '#474951' : '#434c55'), look.pants?.color ?? hex('#4b423d')];
  const top: Omit<Matter, 'geometry'> = {...felt({color: hex(real ? '#474951' : '#434c55'), fuzz: real ? 0.2 : 0.12}), ...look.top};
  const pants: Omit<Matter, 'geometry'> = {...felt({color: hex('#4b423d'), worn: 0.6, fuzz: real ? 0.22 : 0.12}), ...look.pants};
  const under = look.under ?? hex('#c9bda6'), trim = look.trim ?? hex('#6b4522'), shoes = look.shoes?.color ?? hex('#614839');
  /** 软胶版每一块只留颜色。呢子的颜色压暗过，这里提回来 */
  const smooth: [string, V3][] = [['top', scale(topColor, 1.45)], ['pants', scale(pantsColor, 1.45)], ['under', scale(under, 1.3)], ['trim', trim], ['shoes', shoes], ['hands', skin], ['head', skin], ['hair', hairColor], ['hat', hatColor], ['glasses', hex('#2a211c')]];
  const near = look.vinyl ? [
    ...smooth.flatMap(([name, color]) => { const shape = shapes[name as keyof typeof shapes]; return shape ? [piece(shape, {...vinyl(color, Boolean(shape.getAttribute('aBake'))), ...(name === 'head' || name === 'hands' ? {deep: 0.03 * tall, through: scale(skin, 0.3)} : {})})] : []; }),
    ...eyes.map(one => piece(one.shape, bead())),
    ...brows.map(one => piece(one.shape, vinyl(browColor, false))),
  ] : [
    piece(shapes.top, {...top, surface: `${top.surface ?? ''}${RIBS}`}),
    ...(shapes.under ? [piece(shapes.under, felt({color: under, worn: 0.2, fuzz: 0.08}))] : []),
    ...(shapes.trim ? [piece(shapes.trim, horn(trim))] : []),
    piece(shapes.pants, {...pants, surface: `${pants.surface ?? ''}${HEMLINE}`}),
    piece(shapes.shoes, {...leather(hex('#614839'), 0.36), ...look.shoes}),
    piece(shapes.hands, {...flesh(skin, m.R), deep: 0.015 * tall}),
    piece(shapes.head, {...flesh(skin, m.R), deep: (real ? 0.015 : 0.03) * tall}),
    ...(shapes.hair ? [piece(shapes.hair, look.hair! in CUTS ? strands(hairColor, m.R, look.grey) : locks(hairColor, m.R))] : []),
    ...(shapes.hat ? [piece(shapes.hat, hatted(look.hat!, hatColor))] : []),
    ...(shapes.glasses ? [piece(shapes.glasses, bead(hex('#2a211c')))] : []),
    ...eyes.map(one => piece(one.shape, bead())),
    ...brows.map(one => piece(one.shape, eyebrow(browColor, m.R))),
  ];
  // 合成一张皮的简单版：远处用它画，影子不管远近都由它投，一个人只投一次
  const {attributes, index, parts: ranges, many} = wholeOf(three, shape, real ? 2.2 : 2);
  const whole = new three.BufferGeometry();
  for (const [name, one] of Object.entries(attributes)) whole.setAttribute(name, one);
  whole.setIndex(index);
  const tint = new Float32Array(many * 4);
  const paint: Record<string, [V3, number]> = {
    top: [topColor, 0.96], pants: [pantsColor, 0.96], under: [under, 0.96], trim: [trim, 0.5], shoes: [shoes, 0.6],
    hands: [skin, 0.62], head: [skin, 0.62], hair: [scale(hairColor, 0.92), 0.75], eye: [hex('#1d1512'), 0.2], hat: [hatColor, 0.8], glasses: [hex('#2a211c'), 0.4], brow: [scale(browColor, 0.9), 0.75],
  };
  if (look.vinyl) for (const [name, color] of smooth) paint[name] = [color, 0.4];
  for (const {name, from, to} of ranges) for (let i = from; i < to; i += 1) tint.set([...paint[name]![0], paint[name]![1]], i * 4);
  whole.setAttribute('aTint', new three.BufferAttribute(tint, 4));
  const simple = piece(whole, plain());
  for (const {mesh} of near) mesh.userData.depth = undefined;
  const parts = [...near, simple];
  const far = (yes: boolean) => {
    for (const {mesh} of near) mesh.visible = yes === false;
    simple.mesh.material.visible = yes; // 近看时不画它，但影子照样由它投
  };
  far(false);

  const solve = createSkeleton(three, m, shape.wear !== 'pants');
  const [place, one, back, spin, local, turned] = [new three.Vector3(), new three.Vector3(), new three.Matrix4(), new three.Quaternion(), new three.Matrix4(), new three.Euler()];
  const root = ({at, turn}: Stance, matrix: THREE.Matrix4) => matrix.compose(place.set(...at), spin.setFromAxisAngle(one.set(0, 1, 0), (turn * Math.PI) / 180), one.set(tall, tall, tall));
  /** 头上的一小块自己动：绕头转 [抬, 转]，再绕自己转、缩 */
  const onHead = (bone: number, at: V3, [pitch, yaw]: [number, number], roll: number, size: V3) => {
    const {skull} = m;
    local.makeTranslation(...skull).multiply(back.makeRotationFromEuler(turned.set(pitch, yaw, 0, 'YXZ'))).multiply(back.makeTranslation(at[0] - skull[0], at[1] - skull[1], at[2] - skull[2]));
    local.multiply(back.makeRotationZ(roll)).multiply(back.makeScale(...size)).multiply(back.makeTranslation(-at[0], -at[1], -at[2]));
    bones[bone]!.matrix.copy(bones[BONE.head]!.matrix).multiply(local);
  };
  return {
    group, parts, far,
    pose(stance) {
      root(stance, group.matrix);
      group.matrixWorldNeedsUpdate = true;
      solve(stance, (index, from, to, turn, size = [1, 1, 1]) => { bones[index]!.matrix.compose(place.set(...to), turn, one.set(...size)).multiply(back.makeTranslation(-from[0], -from[1], -from[2])); });
      const {gaze, blink, face: {rise, slant, wide, squint}} = stance;
      eyes.forEach((eye, i) => onHead(FACE_BONE.eye[i]!, eye.at, [-gaze[1] * 0.07, gaze[0] * 0.09], 0, [(1 + wide * 0.3 + blink * 0.12) * (1 + 0.16 * young), Math.max(0.1, (1 + wide * 0.8 - squint * 0.35) * (1 - blink * 0.93)) * (1 + 0.16 * young), 1 - blink * 0.4]));
      onHead(FACE_BONE.mane, m.skull, [(stance.trail?.[0] ?? 0) / 57.3, (stance.trail?.[1] ?? 0) / 57.3], 0, [1, 1, 1]);
      brows.forEach((brow, i) => onHead(FACE_BONE.brow[i]!, brow.at, [-rise * 0.9 + blink * 0.03, 0], (i ? 1 : -1) * slant * 0.45, [1, 1 - 0.12 * young, 1]));
    },
    palm(stance, side) {
      const {to, fingers, palm} = solve(stance)[side]!;
      const world = root(stance, new three.Matrix4());
      const way = (p: V3) => new three.Vector3(...p).transformDirection(world).toArray() as V3;
      return {to: new three.Vector3(...to).applyMatrix4(world).toArray() as V3, fingers: way(fingers), palm: way(palm)};
    },
    dispose() { for (const part of parts) part.dispose(); skeleton.dispose(); },
  };
}

/**
 * 一群人。画面里小于四分之一屏高的自动换成简单的一档，一个人只画一次，看不出换了：
 *   const crowd = createCrowd(stage, LOOKS);                          // build 里；...crowd.groups 放进 objects，...crowd.parts 给影子
 *   crowd.pose(path.cast, t, path.cameraAt(t));                       // update 里；cast 是和 LOOKS 一一对应的动作表
 */
export function createCrowd(stage: Stage, looks: ActorLook[]) {
  const people = looks.map(look => createActor(stage, look));
  return {
    people, groups: people.map(one => one.group), parts: people.flatMap(one => one.parts),
    pose(cast: Acting[], t: number, {eye, fov}: {eye: V3; fov: number}) {
      people.forEach((one, i) => {
        const stance = cast[i]!(t), tall = looks[i]!.height ?? 1;
        const [x, y, z] = stance.at, away = Math.hypot(x - eye[0], y + tall * 0.6 - eye[1], z - eye[2]);
        one.far?.(tall / (2 * away * Math.tan((fov * Math.PI) / 360)) < 0.25);
        one.pose(stance);
      });
    },
    dispose() { for (const one of people) one.dispose(); },
  };
}

/** 拿在手里的东西：名字、没人拿时在哪、可能会拿它的人。算出来的位置写进它的 mesh.matrix */
export function carry(stage: Stage, what: string, rest: V3, cast: [Actor, Acting][]) {
  const holds = cast.flatMap(([body, acting]) => acting.takes.filter(one => one.what === what).map(({side, from, to}) => ({by: (t: number) => body.palm(acting(t), side), from, to}))).sort((a, b) => a.from - b.from);
  return createCarry(stage.three, rest, holds.map((hold, i) => ({...hold, to: Math.min(hold.to, holds[i + 1]?.from ?? Infinity)})));
}
export {createActing, wool, type Acting};
