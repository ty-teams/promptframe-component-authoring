/**
 * 选人。写实微缩（real）和三头身 Q 版（toy）两套身体，一个词一个人，演法和 actor.ts 的动作表完全一样。
 *
 *   const WANG = person('uncle');                                             // 中年男，写实
 *   const MEI = person('woman', {style: 'toy', top: '#3f6b5c'});              // Q 版青年女，只换外衣颜色
 *   // 动作表、放进场景照 actor.ts：createActing(timeline, WANG, [...])，createActor(stage, WANG)
 *
 * 有谁：man 青年男（毛衣）、woman 青年女（齐耳短发、敞开的夹克）、uncle 中年男（秃顶、开衫、有肚子）、
 *       elder 老人（花白头发往后梳、微驼、走得慢）、child 小孩（刘海、背带裤，个子小）。
 * 发型写 cut：crop 短发、combed 往后梳、lob 齐耳、tied 扎马尾，一大缕一大缕的，近看有丝，走动转头时发梢跟着晃；hair 是颜色，grey 白几成，long 多长。
 *       person('man', {cut: 'combed', hair: '#3a332f', grey: .4})。还有老的几款：short bob bun curly bald swept fringe none。
 * 干什么的写 as：soldier 士兵、clerk 文员、doctor 医生和科学家、worker 工人、farmer 农民。例如 person('woman', {as: 'doctor'})。
 * 高矮按世界里的单位：height 是青年男的个子，别人照比例来，不写是 1。
 * 同一种身体只捏一次，所以同类的人多几个不多花时间；第一个大约要半秒到一秒。
 * 满街的人用 actor.ts 的 createCrowd：远处的自动换成省时间的一档。动作表的起步时刻错开一点，步子就不会齐。
 */
import type {ActorLook} from './actor';
import {hex, type V3} from './maths';
import type {Hair} from './actorbody';
import type {Build} from './figurebody';
import {felt} from './figurelook';

export type Who = 'man' | 'woman' | 'uncle' | 'elder' | 'child';
export type Dress = {
  /** real 写实微缩，toy 三头身 */
  style?: Build;
  height?: number;
  /** 颜色都写成 '#8a4a36' 这样：外衣、裤子、里面那件、头发、皮肤 */
  top?: string; pants?: string; under?: string; hair?: string; skin?: string;
  /** 发型；白头发占几成（0 到 1）；头发多长（0.8 到 1.4） */
  cut?: Hair; grey?: number; long?: number;
  /** 干什么的：换好衣服、帽子、眼镜，颜色还能照上面几样再改 */
  as?: Job;
  /** 全身光滑的软胶，像搪胶公仔，配 toy 最像 */
  vinyl?: boolean;
};

type Role = Omit<ActorLook, 'top' | 'pants' | 'skin' | 'hairColor' | 'build' | 'under'> & {tall: number; colors: {top: string; pants: string; under?: string; hair: string; skin: string}; toy: Partial<Pick<ActorLook, 'heads' | 'stout' | 'frame'>> & {tall?: number}};
const ROLES: Record<Who, Role> = {
  man: {tall: 1, hair: 'crop', colors: {top: '#4d5b78', pants: '#53504f', hair: '#574234', skin: '#d59b6e'}, toy: {}},
  woman: {
    tall: 0.945, heads: 7.2, hair: 'lob', outfit: 'jacket', frame: {shoulder: 0.88, waist: 0.88, hip: 1, limb: 0.88, bust: 0.006, jaw: 0.14},
    colors: {top: '#9c5743', pants: '#4b494b', under: '#ddd2bd', hair: '#4d3a33', skin: '#e9ae7e'}, toy: {heads: 3, frame: {shoulder: 0.88, waist: 0.88, hip: 0.95, limb: 0.9, jaw: 0.06}, tall: 0.95},
  },
  uncle: {
    tall: 0.97, heads: 7.1, stout: 1.14, hair: 'bald', outfit: 'cardigan', frame: {waist: 1.1, hip: 1.04, belly: 0.017, limb: 1.02, jaw: -0.06},
    colors: {top: '#626a47', pants: '#7a5a40', under: '#ddd2bd', hair: '#4a3a32', skin: '#a37153'}, toy: {heads: 3, stout: 1.1, frame: {waist: 1.06, belly: 0.02}, tall: 0.97},
  },
  elder: {
    tall: 0.93, heads: 6.9, hair: 'combed', grey: 0.75, frame: {shoulder: 0.93, waist: 1.03, limb: 0.92, belly: 0.008, stoop: 17, pace: 0.7, jaw: 0.05},
    colors: {top: '#8d8378', pants: '#53504f', hair: '#5a524c', skin: '#cc8d68'}, toy: {heads: 2.95, frame: {shoulder: 0.96, belly: 0.01, stoop: 10, pace: 0.7}, tall: 0.94},
  },
  child: {
    tall: 0.71, heads: 4.7, hair: 'fringe', outfit: 'dungarees', frame: {shoulder: 0.92, waist: 0.98, limb: 0.96, jaw: 0.13, pace: 1.05, young: 1},
    colors: {top: '#a35e45', pants: '#5b6e88', hair: '#5f4233', skin: '#dc9562'}, toy: {heads: 2.65, frame: {limb: 0.98}, tall: 0.8},
  },
};

/** 换身衣服、换顶帽子就换一种人 */
export type Job = 'soldier' | 'clerk' | 'doctor' | 'worker' | 'farmer';
const JOBS: Record<Job, Pick<ActorLook, 'outfit' | 'hat' | 'glasses'> & {hatColor?: string; colors: Partial<Role['colors']>}> = {
  soldier: {outfit: 'jacket', hat: 'helmet', hatColor: '#4f5540', colors: {top: '#6a6b4c', pants: '#6a6b4c', under: '#8c8262'}},
  clerk: {outfit: 'cardigan', glasses: true, colors: {top: '#5b6472', pants: '#4b494b', under: '#ddd6c6'}},
  doctor: {outfit: 'coat', glasses: true, colors: {top: '#e4e0d6', pants: '#4d5664', under: '#8fa6b4'}},
  worker: {outfit: 'dungarees', hat: 'hardhat', hatColor: '#c9962e', colors: {top: '#8a8378', pants: '#4a5a72'}},
  farmer: {outfit: 'dungarees', hat: 'straw', hatColor: '#b99a5c', colors: {top: '#b9a988', pants: '#6e5a42'}},
};

export function person(who: Who, {style = 'real', height = 1, as, vinyl, cut, grey, long, ...dress}: Dress = {}): ActorLook {
  const {colors: own, toy, tall, ...plain} = ROLES[who];
  const {colors: uniform, hatColor, ...worn} = as ? JOBS[as] : {colors: {}, hatColor: undefined};
  const [colors, body] = [{...own, ...uniform}, {...plain, ...worn, hatColor: hatColor ? hex(hatColor) : undefined}];
  const real = style === 'real';
  const {tall: short = tall, ...round} = toy;
  const color = {...colors, ...dress};
  const fuzz = real ? 0.2 : 0.12;
  /** 照着眼睛看到的颜色写就行：呢子受光会发亮发艳，这里先压下去 */
  const cloth = (c: string): V3 => { const [r, g, b] = hex(c), grey = (r + g + b) / 3; return [r, g, b].map(v => (v * 0.86 + grey * 0.14) * 0.52) as V3; };
  return {
    ...body, ...(cut ? {hair: cut, grey: undefined} : {}), ...(grey === undefined ? {} : {grey}), long, vinyl, ...(real ? {} : {heads: undefined, stout: undefined, frame: undefined, ...round}), build: style, height: height * (real ? tall : short),
    top: felt({color: cloth(color.top), fuzz}), pants: felt({color: cloth(color.pants), worn: 0.6, fuzz}), under: color.under ? cloth(color.under) : undefined, hairColor: hex(color.hair), skin: hex(color.skin),
  };
}
