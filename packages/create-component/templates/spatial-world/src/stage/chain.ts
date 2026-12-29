/**
 * 一个接一个：骨牌倒过去、灯一盏盏亮、船一艘艘靠岸、产量一年年翻。先排好每一下在第几秒，镜头、声音、字、尘土都照这张表走，再快也每一下都对得上。
 *
 *   const chain = createChain({count: 12, push: 1, first: 1.8, gap: .5, faster: .94});
 *   //  push 第 0 个开始动，first 它碰上第 1 个，往后隔 gap 秒一下，每次的间隔乘 faster。都是秒。越大越慢就写 1.1
 *   chain.at(4)       第 4 个被碰上是第几秒，声音表和字照它写
 *   chain.step(t)     这一刻走到第几个，带小数，一路连着
 *   chain.since(4, t) 第 4 个被碰上多久了，还没碰上是负的
 *   sound: chainSound(chain, 'fall', {tall: i => .05*1.4**i, land: 1.5})   整条声音：越高的越沉越响，风跟着大起来，最后一个陷进地里，沙石再落一阵
 *
 * 一个比一个大时，用 createChase 跟着拍：世界迎着镜头缩，轮到谁，谁就是一个单位高。它在画面里钉住不动，飞过去的是身后的东西。
 *
 *   const chase = createChase(chain, {size: i => 6*1.4**i, foot: i => [0, 0, -20*1.4**i], keys: [{at: 0, eye: [2.4, .5, 2.8], look: [0, .4, 0], fov: 40}, …]});
 *   //  size 有多高，foot 脚站在哪，都照真实大小写。keys 的 at 是第几个；眼睛、看哪都按“当前那个有多高”写，原点在它脚下
 *   createPath 里：cameraAt: chase.cameraAt      update 里：chase.put(t, everything)
 */
import type * as THREE from 'three';
import {clamp01, curve, ease, mix, type V3} from './maths';
import {tilted} from './timeline';
import type {CameraPose, Sound} from './types';

export type Chain = ReturnType<typeof createChain>;
export function createChain({count, push = 0, first, gap, faster = 1}: {count: number; /** 第 0 个开始动的那一秒 */ push?: number; first: number; gap: number; faster?: number}) {
  const even = Math.abs(1 - faster) < 1e-6, last = count - 1;
  const at = (i: number) => i <= 0 ? push : first + gap * (even ? i - 1 : (1 - faster ** (i - 1)) / (1 - faster));
  return {
    count, at,
    since: (i: number, t: number) => t - at(i),
    /** 到头以后停在最后一个上。past 是不停，照原来的快慢接着数，跟拍靠它冲到位 */
    step(t: number, past = false) {
      if (t <= push) return 0;
      // 起头是慢慢倾过去的，碰上第 1 个那一刻的快慢正好接上后面
      if (t < first) return ((t - push) / (first - push)) ** Math.max(1, (first - push) / gap);
      const gone = (t - first) / gap;
      const more = even ? gone : Math.log(Math.max(0.02, 1 - gone * (1 - faster))) / Math.log(faster);
      return past ? 1 + more : Math.min(last, 1 + more);
    },
  };
}

/** 什么东西撞什么声音，和声音表里的短声同名；wood 是门板 */
const STRUCK = {tile: 'tile', book: 'book', wood: 'door', stone: 'stone'} as const;
/** 一整条撞过去的声音，直接当声音表用。还要加别的就展开：{...chainSound(…), pads: […], spaces: […]}。beat 是 chain 从哪一段开头起算秒数 */
export function chainSound(chain: Chain, beat: string, {tall, made = () => 'wood', land, loud = 1, wind = 1, accent = 0}: {
  /** 第几个有多高，米。声音低到哪，观众就信它有多大 */ tall: (i: number) => number;
  /** 什么做的，几种材质音色全不一样，一路换着来才好听。tile 是骨牌、木牌，脆；book 是书，闷；wood 是门板，空腔里咚一声再吱一下；stone 是石头、水泥，硬，带碎渣 */ made?: (i: number) => keyof typeof STRUCK;
  /** 最后一个被碰上以后，过几秒自己倒下去，陷进地里。写了才有那一声和后面落的沙石，片尾给它留 4 秒 */ land?: number;
  /** 撞击、风各多响，1 是正常 */ loud?: number; wind?: number; /** 又密又一样大的一串，每隔几下重一声才有节奏，写 4 */ accent?: number;
}): Sound {
  const last = chain.count - 1, sizes = Array.from({length: chain.count}, (_, i) => tall(i)), end = sizes[last]!, least = Math.min(...sizes);
  const span = Math.log(Math.max(...sizes) / least) || 1, full = 0.45 * loud, quiet = full * Math.max(0.36, Math.exp(-0.4 * span));
  const hits: Sound['hits'] = [], layers: Sound['layers'] = [];
  const add = (kind: Sound['hits'][number]['kind'], second: number, gain: number, size?: number) => { if (gain > 0) hits.push({kind, at: [beat, 0, second], gain, size}); };
  let before = -1;
  for (let i = 1; i <= last; i += 1) {
    const second = chain.at(i), size = sizes[i]!, heavy = i === last || (accent > 0 && i % accent === 0);
    if (second - before < 0.08 && !heavy) continue;   // 挤得太密就挑着响，不然糊成一片
    before = second;
    const gain = quiet * (full / quiet) ** (Math.log(size / least) / span) * Math.max(1, size) ** 0.12 * (accent > 0 && !heavy ? 0.62 : 1);   // 高过人的再加一点，听着才一级比一级厚
    add(STRUCK[made(i)], second, gain, size);
    if (size > 1) add('whoosh', second - 0.1, gain * 0.3, size);   // 一人高往上，倒下来先压过来一阵风
  }
  const over = chain.at(last) + (land ?? 0);
  if (land !== undefined) {
    add('creak', chain.at(last) + 0.08, full * 1.2, end);
    add('riser', over, full);
    add('whoosh', over - 0.1, full, end);
    add('slump', over, full * 1.4, end);
  }
  layers.push({kind: 'air', from: [beat, 0], to: [beat, 0, over + 4], gain: 0.3});   // 底下一直有一点空气声，不会从死静里突然响起来
  // 风从半人高的东西开始有，越大越响
  const windy = sizes.findIndex(size => size > 0.6), air = (size: number) => wind * clamp01(0.1 + Math.log(size / 0.6) / 3);
  if (windy >= 0) layers.push({kind: 'wind', from: [beat, 0, chain.at(windy) - 0.8], to: [beat, 0, over + 0.8], gain: [air(sizes[windy]!), air(end)]});
  return {layers, hits, sprinkles: [], pads: []};
}

export type ChaseKey = {/** 第几个 */ at: number; eye: V3; look: V3; fov: number; roll?: number; blur?: number};
export function createChase(chain: Chain, {size, foot, keys, lead = 0.5, land = 2, sway}: {
  size: (i: number) => number; foot: (i: number) => V3; keys: ChaseKey[];
  /** 眼睛走在前头几个，0.5 是看着正要碰上的那两个中间 */ lead?: number;
  /** 最后几秒刹住，和机位表里的 land 一个意思，写小了是猛地收住 */ land?: number;
  /** 手里的晃、撞击的抖：在当前那个的尺度上给眼睛加一点 */ sway?: (t: number) => {eye?: V3; look?: V3; roll?: number};
}) {
  const last = chain.count - 1, over = chain.at(last), rows = keys.length > 1 ? keys : [keys[0]!, {...keys[0]!, at: keys[0]!.at + 1}], end = rows.length - 1;
  // 机位表后面顺着多排一行，走到最后一行时不减速：收住只归「跟到第几个」管，两边都减就成了刹两回
  const beyond = (list: number[]) => [...list, 2 * list[end]! - list[end - 1]!], when = beyond(rows.map(key => key.at)), line = (of: (key: ChaseKey) => number) => curve(when, beyond(rows.map(of)));
  const line3 = (of: (key: ChaseKey) => V3) => { const [x, y, z] = [0, 1, 2].map(i => line(key => of(key)[i]!)); return (g: number): V3 => [x!(g), y!(g), z!(g)]; };
  const eye = line3(key => key.eye), look = line3(key => key.look), fov = line(key => key.fov), roll = line(key => key.roll ?? 0), blur = line(key => key.blur ?? 0);

  // 一路跟得死死的，到头才刹：从那一刻的快慢起，刹 land 秒，正好停在最后一个上。从哪一刻开始刹是算出来的
  const chased = (t: number) => chain.step(t, true) + lead * ease(chain.at(0), chain.at(1), t), speed = (t: number) => (chased(t + 1e-3) - chased(t - 1e-3)) * 500;
  let [brake, late] = [chain.at(0), over];
  for (let k = 0; k < 40; k += 1) { const t = (brake + late) / 2; if (last - chased(t) > (speed(t) * land) / 3) brake = t; else late = t; }
  const left = last - chased(brake);
  /** 镜头跟到第几个 */
  const followed = (t: number) => t < brake ? chased(t) : last - left * (1 - clamp01((t - brake) / land)) ** 3;

  /** 第 g 个（带小数）有多高、脚在哪。大小按倍数过渡，位置跟着大小走，一串越来越大的东西才会一个样 */
  const measure = (g: number) => {
    const i = Math.min(last - 1, Math.max(0, Math.floor(g))), f = g - i, a = size(i), b = size(i + 1), tall = a * (b / a) ** f;
    const u = Math.abs(b / a - 1) < 1e-6 ? f : (tall - a) / (b - a), from = foot(i), to = foot(i + 1);
    return {tall, base: from.map((v, k) => mix(v, to[k]!, u)) as V3};
  };
  return {
    followed,
    /** 当前那个有多高，真实大小。雾、影子范围、虚化都可以照它换 */
    tall: (t: number) => measure(followed(t)).tall,
    blur: (t: number) => blur(followed(t)),
    cameraAt(t: number, seenFrom = t): CameraPose {
      const g = followed(t), more = sway?.(t), here = measure(g), there = t === seenFrom ? here : measure(followed(seenFrom));
      const k = here.tall / there.tall, shift = here.base.map((v, i) => (v - there.base[i]!) / there.tall);
      const put = (v: V3, extra: V3 = [0, 0, 0]): V3 => v.map((x, i) => (x + extra[i]!) * k + shift[i]!) as V3;
      const from = put(eye(g), more?.eye), to = put(look(g), more?.look);
      return {eye: from, look: to, up: tilted(from, to, roll(g) + (more?.roll ?? 0)), fov: fov(g)};
    },
    /** 每帧把装着整个世界的 Group 摆好：当前那个的脚在原点，一个单位高 */
    put(t: number, group: THREE.Object3D) {
      const {tall, base} = measure(followed(t));
      group.scale.setScalar(1 / tall);
      group.position.set(-base[0] / tall, -base[1] / tall, -base[2] / tall);
    },
    /** 东西只在当前那个多大的时候才露面：小的到时候自己退场，还没轮到的先不画 */
    fits(t: number, from: number, until: number) {
      const {tall} = measure(followed(t));
      return tall >= from && tall <= until;
    },
  };
}
