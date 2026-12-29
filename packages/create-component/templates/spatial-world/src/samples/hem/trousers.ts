/**
 * 一条卷着边的裤子。裤脚多买了三道，卷在外面；放一道，就是把卷着的那一圈往外翻下来，裤腿长出一截。
 * 一直露在外面的布洗褪了色，卷在里头的没褪，所以放下来几回，裤腿上就有几圈深浅，每圈接头的地方是一道磨白的旧折印。
 * 尺寸都是米，脚底在 y = 0。shape 每帧照当时的个头重捏一次。它只会站着；人要蹲，换成演员自己的裤子，裤脚用下面的 createCuffs。
 */
import {curve, mix, type V3} from '../../stage/maths';
import type {Actor} from '../../stage/actor';
import {BONE} from '../../stage/actorbody';
import {createSolids, type Matter} from '../../stage/solids';
import {WEAVE} from '../../stage/surfaces';
import type {Stage} from '../../stage/types';

/**
 * 放过几回的裤腿：一直露在外面的洗褪了（old），后放下来的还深（raw），接头是一道磨白的旧折印。
 * p 是在布上的位置，米：x 绕着腿，y 从腰往下。fold：第一道折边在哪、一道多宽、放下来几道、还剩几道
 */
export const AGED = /* glsl */ `${WEAVE}
  vec3 aged(vec3 old, vec3 raw, vec4 fold, vec2 p){
    float under = (p.y - fold.x)/fold.y, ring = clamp(floor(under) + 1., 0., 3.); vec4 cloud = texture2D(uNoise, p*vec2(3.1, 2.3));
    vec3 c = weave(mix(old, raw, ring < .5 ? 0. : .34 + .22*ring), p, cloud.g);                      // 越晚放下来的，洗得越少
    float near = abs(under - floor(under + .5))*fold.y, on = step(-.4, under)*step(under, fold.z + .4)*step(.5, fold.z), w = max(.0011, fwidth(p.y)*.7);
    c = mix(c, old*1.3 + .06, clamp((1. - smoothstep(w*.3, w, near))*on*(.55 + .6*cloud.r), 0., 1.)*.8);
    return c*(1. - .16*on*(1. - smoothstep(w, w*4., near))); }`;

export type Wear = {/** 个头，米 */ tall: number; /** 第几条裤子的颜色：洗褪的、没洗过的 */ faded: V3; fresh: V3;
  /** 裤腿从腰往下到第一道折边多长（米）、一道多宽、已经放下来几道、还卷着几道 */ long: number; band: number; down: number; left: number; /** 正在翻的这一道翻了几成 */ flip: number};

const ROWS = 72, ROLL = 26, AROUND = 72;
export function createTrousers(stage: Stage, unit: number) {
  const {three} = stage, COUNT = 2 * (ROWS + 1 + ROLL + 1) * (AROUND + 1);
  const spots = new three.Float32BufferAttribute(new Float32Array(COUNT * 3), 3), lay = new three.Float32BufferAttribute(new Float32Array(COUNT * 4), 4), faces: number[] = [];
  for (let leg = 0; leg < 2; leg += 1) for (const [from, rows] of [[0, ROWS], [ROWS + 1, ROLL]] as const) for (let i = 0; i < rows; i += 1) for (let k = 0; k < AROUND; k += 1) {
    const a = (leg * (ROWS + ROLL + 2) + from + i) * (AROUND + 1) + k, b = a + AROUND + 1; faces.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const geometry = new three.BufferGeometry(); geometry.setAttribute('position', spots); geometry.setAttribute('aLay', lay); geometry.setIndex(faces);
  const uniforms = {uFaded: {value: new three.Vector3()}, uFresh: {value: new three.Vector3()}, uFold: {value: new three.Vector4()}};
  const cloth = createSolids(stage, {
    geometry, color: [1, 1, 1], roughness: 0.95, gloss: 0, thin: true, uniforms, declare: `uniform vec3 uFaded; uniform vec3 uFresh; uniform vec4 uFold; ${AGED}`,
    // vLay：沿裤腿往下多远、绕着走多远（米）、是不是卷着的那一圈、竖缝有多近。uFold：第一道折边在哪、一道多宽、放下来几道
    surface: /* glsl */ `{
      albedo = vLay.z > .5 ? weave(mix(uFaded, uFresh, .16), vLay.yx, .5) : aged(uFaded, uFresh, uFold, vLay.yx);
      albedo *= 1. - .3*(1. - smoothstep(.0004, .0014 + fwidth(vLay.w), vLay.w));                    // 裤腿外侧的竖缝
    }`,
  });
  cloth.mesh.scale.setScalar(unit);
  cloth.place(0, [0, 0, 0]); cloth.commit();
  const girth = curve([0, 0.1, 0.28, 0.4, 0.46, 0.5, 0.56], [0.0465, 0.0468, 0.0515, 0.0535, 0.0505, 0.044, 0.034]), lane = curve([0, 0.28, 0.42, 0.5, 0.56], [0.053, 0.0485, 0.0445, 0.036, 0.03]);
  /** 裤腿在离地 y 的地方：正中偏多少、多粗。a 是绕到哪，0 朝前 */
  const skin = (tall: number, side: number, y: number, a: number, fat = 0): V3 => {
    const h = Math.max(0, y / tall), r = girth(h) * tall + fat, crumple = 0.0016 * (Math.sin(y * 95 + 2.2 * Math.sin(a + side) + side * 2) * Math.exp(-(((h - 0.27) / 0.06) ** 2)) + 0.8 * Math.sin(y * 70 - 1.7 * Math.cos(a * 2 + side)) * Math.exp(-(((h - 0.09) / 0.05) ** 2)));
    const x = r * Math.sin(a) + crumple * Math.sin(a), z = r * Math.cos(a) * 0.98 + crumple * Math.cos(a) + 0.0025 * Math.cos(a * 3) * (1 - h);
    return [side * lane(h) * tall + x, y, z];
  };
  let now: Wear | undefined;
  const bottomOf = ({tall, long, band, down}: Wear) => 0.56 * tall - long - band * down;
  /** 卷边那一圈上的一点：d 是离折边多远（0 到 1 道），out 是朝外多厚 */
  const cuff = (wear: Wear, side: number, d: number, a: number, out: number): V3 => {
    const turn = Math.PI * wear.flip, at = bottomOf(wear), y = at + d * wear.band * Math.cos(turn) - out * Math.sin(turn), fat = 0.0016 + d * wear.band * Math.sin(turn) * 0.8 + out * Math.max(0.15, Math.cos(turn)) * (wear.flip > 0.5 ? 0.3 : 1);
    const p = skin(wear.tall, side, at, a, fat + 0.0012); return [p[0], y, p[2]];
  };
  const shape = (wear: Wear) => {
    now = wear; const {tall, band, down, left} = wear, bottom = bottomOf(wear), top = 0.56 * tall;
    let i = 0; const put = (p: V3, s: number, a: number, r: number, kind: number) => { spots.setXYZ(i, ...p); lay.setXYZW(i, s, a * r, kind, Math.abs(Math.abs(a) - Math.PI / 2) * r); i += 1; };
    for (const side of [-1, 1]) {
      for (let row = 0; row <= ROWS; row += 1) for (let k = 0; k <= AROUND; k += 1) { const y = mix(top, bottom, row / ROWS), a = (k / AROUND) * 2 * Math.PI - Math.PI; put(skin(tall, side, y, a), top - y, a, girth(y / tall) * tall, 0); }
      const thick = 0.0011 + 0.0011 * left;   // 卷着几道就有几层厚
      for (let row = 0; row <= ROLL; row += 1) for (let k = 0; k <= AROUND; k += 1) {
        const u = row / ROLL, a = (k / AROUND) * 2 * Math.PI - Math.PI;   // 从折边底下绕出来，往上走一道，到顶再收进去
        const d = left < 0.5 ? 0 : u < 0.2 ? 0 : u < 0.84 ? (u - 0.2) / 0.64 : 1, out = left < 0.5 ? 0 : u < 0.2 ? thick * Math.sin((u / 0.2) * Math.PI / 2) : u < 0.84 ? thick * (1 + 0.25 * Math.sin(d * Math.PI)) : thick * Math.cos(((u - 0.84) / 0.16) * Math.PI / 2);
        const p = left < 0.5 ? skin(tall, side, bottom, a) : cuff(wear, side, d, a, out);
        put(p, top - bottom + d * band, a, girth(0.05) * tall, 1);
      }
    }
    uniforms.uFaded.value.set(...wear.faded); uniforms.uFresh.value.set(...wear.fresh); uniforms.uFold.value.set(wear.long, band, down, left);
    spots.needsUpdate = lay.needsUpdate = true; geometry.computeVertexNormals();
    const n = geometry.getAttribute('normal');   // 前后接缝处两列点重在一起，法线取平均，不留一道棱
    for (let row = 0; row < 2 * (ROWS + ROLL + 2); row += 1) { const a = row * (AROUND + 1), b = a + AROUND, m: V3 = [n.getX(a) + n.getX(b), n.getY(a) + n.getY(b), n.getZ(a) + n.getZ(b)], l = Math.hypot(...m) || 1; for (const j of [a, b]) n.setXYZ(j, m[0] / l, m[1] / l, m[2] / l); }
    n.needsUpdate = true;
  };
  /** 固定裤脚的那圈针脚：第 side 条腿，绕到 a（弧度，0 朝前），米。还有卷边就缝在卷边上，放完了缝在裤脚上 */
  const stitchAt = (side: number, a: number): V3 => now!.left < 0.5 ? skin(now!.tall, side, bottomOf(now!) + 0.011, a, 0.0006) : cuff(now!, side, 0.7, a, 0.0011 + 0.0011 * now!.left + 0.0007);
  return {...cloth, shape, stitchAt, bottomOf};
}

/**
 * 跟着演员小腿走的一双裤脚：先是垂着的一截，往上一翻就是卷边。人蹲下、迈步都贴着腿。
 * 尺寸按身高算 1，写的是他站直时的位置：从 fold 那么高折，一道 band 宽，middle 是裤腿正中离身子中线多远，round 是裤腿左右、前后多粗。sock 给颜色就在里面套一截袜子。surface 里读 vLay：x 离折边多远，y 绕着走多远，z 是翻上去几成的负数
 */
export function createCuffs(stage: Stage, actor: Actor, matter: Omit<Matter, 'geometry'>, {fold, band, middle, round: [wide, deep], sock}: {fold: number; band: number; middle: number; round: [number, number]; sock?: V3}) {
  const {three} = stage, UP = 5, FLAP = 22, SOCK = sock ? 8 : 0, LINES = UP + FLAP + SOCK, MANY = 2 * LINES * (AROUND + 1), faces: number[] = [];
  const spots = new three.Float32BufferAttribute(new Float32Array(MANY * 3), 3), lay = new three.Float32BufferAttribute(new Float32Array(MANY * 3), 3), bake = new three.Float32BufferAttribute(Float32Array.from({length: MANY * 3}, (_, i) => (i % 3 === 1 ? 0 : 1)), 3);
  for (let leg = 0; leg < 2; leg += 1) for (let row = 0; row < LINES - 1; row += 1) if (row !== UP + FLAP - 1) for (let k = 0; k < AROUND; k += 1) { const a = (leg * LINES + row) * (AROUND + 1) + k, b = a + AROUND + 1; faces.push(a, b, a + 1, b, b + 1, a + 1); }
  const geometry = new three.BufferGeometry(); geometry.setAttribute('position', spots); geometry.setAttribute('aLay', lay); geometry.setAttribute('aBake', bake); geometry.setIndex(faces);
  const cloth = createSolids(stage, {...matter, geometry, thin: true, uniforms: {...matter.uniforms, uSock: {value: new three.Vector3(...(sock ?? [1, 1, 1]))}}, declare: `uniform vec3 uSock; ${matter.declare ?? ''}`, surface: `float open = 1.; ${matter.surface ?? ''}if (vLay.z > .5) albedo = uSock;`});
  cloth.place(0, [0, 0, 0]); cloth.commit(); cloth.mesh.matrixAutoUpdate = false; actor.group.add(cloth.mesh);
  const bones = [0, 1].map(side => actor.group.children[BONE.leg[side]! + 3]!), spot = new three.Vector3();
  /** 左腿、右腿各翻上去几成。先摆好演员再叫它 */
  const shape = (flips: [number, number]) => {
    let i = 0;
    for (const side of [0, 1]) for (let row = 0; row < LINES; row += 1) for (let k = 0; k <= AROUND; k += 1) {
      const a = (k / AROUND) * 2 * Math.PI - Math.PI, turn = Math.PI * flips[side]!, sag = (1 - flips[side]!) * 0.0016 * Math.sin(a * 3 + side);
      let y: number, fat: number, s = 0, kind = 0;
      if (row < UP) [y, fat, s] = [fold + 0.016 * (1 - row / (UP - 1)), 0.0008, -0.016 * (1 - row / (UP - 1))];
      else if (row < UP + FLAP) { const u = (row - UP) / (FLAP - 1), d = Math.min(1, u / 0.9), thick = 0.0024 * flips[side]! * (u > 0.9 ? 1 - (u - 0.9) / 0.1 : Math.min(1, u * 12)); [y, fat, s, kind] = [fold - d * band * Math.cos(turn), 0.0008 + thick + d * band * Math.sin(turn) * 0.7 + sag * d, d * band, -flips[side]!]; }
      else [y, fat, kind] = [0.028 + 0.075 * ((row - UP - FLAP) / (SOCK - 1)), -0.0085, 1];
      spot.set((side ? -1 : 1) * middle + (wide + fat) * Math.sin(a), y, (deep + fat) * Math.cos(a)).applyMatrix4(bones[side]!.matrix);
      spots.setXYZ(i, spot.x, spot.y, spot.z); lay.setXYZ(i, s, a * wide, kind); i += 1;
    }
    spots.needsUpdate = lay.needsUpdate = true; geometry.computeVertexNormals();
    const n = geometry.getAttribute('normal');
    for (let row = 0; row < 2 * LINES; row += 1) { const a = row * (AROUND + 1), b = a + AROUND, m: V3 = [n.getX(a) + n.getX(b), n.getY(a) + n.getY(b), n.getZ(a) + n.getZ(b)], l = Math.hypot(...m) || 1; for (const j of [a, b]) n.setXYZ(j, m[0] / l, m[1] / l, m[2] / l); }
    n.needsUpdate = true;
  };
  return {...cloth, shape};
}
