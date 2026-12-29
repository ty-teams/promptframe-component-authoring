/**
 * 一盘下到一半的棋。一格是一个单位，棋盘正中是原点，盘面在 y = 0。
 *
 *   const set = createChess(stage, {white: [['queen', 0, 1], …], black: [['king', 1, -2], …]});   // [哪个子, 横着第几格, 竖着第几格]
 *   objects: set.meshes      set.solids 交给 createShadow
 *   set.move('white', 0, [x, y, z], turn); set.commit();      // 每帧挪要动的那几个，第几个照上面写的顺序数
 *
 * 子是车出来的，轮廓在 SHAPES 里：[半径, 高] 从下往上。马的头是一块照轮廓切的板。
 */
import type * as THREE from 'three';
import {hex, type V3} from '../../../stage/maths';
import {createSolids, type Solids} from '../../../stage/solids';
import {wood} from '../../../stage/surfaces';
import type {Stage} from '../../../stage/types';
import {createWorkshop, skins} from '../../../stage/workshop';

export type Man = 'pawn' | 'rook' | 'knight' | 'bishop' | 'queen' | 'king';
export type Placed = [man: Man, column: number, row: number];
type Line = [number, number][];
const FOOT: Line = [[0.33, 0], [0.35, 0.05], [0.34, 0.12], [0.27, 0.17], [0.27, 0.21], [0.22, 0.25]];
const SHAPES: Record<Man, Line> = {
  pawn: [...FOOT, [0.13, 0.42], [0.105, 0.6], [0.17, 0.64], [0.17, 0.68], [0.1, 0.71], [0.155, 0.78], [0.175, 0.87], [0.155, 0.96], [0.09, 1.02], [0.001, 1.045]],
  rook: [...FOOT, [0.185, 0.42], [0.165, 0.82], [0.2, 0.88], [0.26, 0.93], [0.265, 1.22], [0.2, 1.22], [0.195, 1.1], [0.001, 1.1]],
  knight: [...FOOT, [0.24, 0.3], [0.24, 0.36], [0.001, 0.36]],
  bishop: [...FOOT, [0.14, 0.5], [0.105, 0.86], [0.18, 0.92], [0.18, 0.96], [0.11, 1], [0.15, 1.08], [0.175, 1.2], [0.14, 1.34], [0.06, 1.44], [0.05, 1.47], [0.06, 1.5], [0.045, 1.54], [0.001, 1.555]],
  queen: [...FOOT, [0.16, 0.5], [0.12, 1.02], [0.2, 1.1], [0.2, 1.14], [0.125, 1.18], [0.15, 1.3], [0.235, 1.52], [0.2, 1.52], [0.14, 1.47], [0.07, 1.53], [0.05, 1.56], [0.065, 1.61], [0.045, 1.66], [0.001, 1.675]],
  king: [...FOOT, [0.17, 0.5], [0.13, 1.1], [0.215, 1.18], [0.215, 1.23], [0.13, 1.27], [0.155, 1.4], [0.225, 1.62], [0.2, 1.68], [0.06, 1.75], [0.001, 1.76]],
};
export const TALL = (man: Man) => man === 'knight' ? 1.28 : man === 'king' ? 2.02 : Math.max(...SHAPES[man].map(([, y]) => y));
/** 马头，侧面看，嘴朝右 */
const HEAD: Line = [[-0.2, 0.3], [-0.23, 0.6], [-0.2, 0.86], [-0.1, 1.08], [-0.03, 1.2], [0.0, 1.29], [0.05, 1.17], [0.14, 1.11], [0.24, 0.97], [0.31, 0.86], [0.28, 0.77], [0.2, 0.76], [0.11, 0.8], [0.04, 0.76], [0.1, 0.62], [0.17, 0.46], [0.19, 0.3]];

export function createChess(stage: Stage, sides: {white: Placed[]; black: Placed[]}) {
  const {three} = stage, plain = wood({color: hex('#7c5530'), scale: 0.45});
  // 棋盘：一整块，格子是嵌进去的两种木头，每格纹路方向不同，缝里一线暗
  const board = createSolids(stage, {
    geometry: new three.BoxGeometry(9.3, 0.5, 9.3).translate(0, -0.25, 0), ...plain, roughness: 0.34,
    surface: /* glsl */ `${plain.surface}{
      vec2 q = vWorld.xz + 4., cell = floor(q), f = abs(fract(q) - .5); bool in_ = vWorld.y > -.002 && all(greaterThan(q, vec2(0.))) && all(lessThan(q, vec2(8.)));
      vec3 luck = dice(vec3(cell, 2.)); float dark = mod(cell.x + cell.y, 2.); vec3 at = luck.x > .5 ? vWorld : vWorld.zyx;
      vec4 grain = noiseOn(vec3(at.x*.16, 0., at.z*2.6) + luck*9., vec3(0., 1., 0.)), pore = noiseOn(vec3(at.x*.6, 0., at.z*14.) + luck*5., vec3(0., 1., 0.));
      vec3 maple = mix(vec3(.50, .34, .185), vec3(.68, .50, .30), grain.g), walnut = mix(vec3(.052, .027, .015), vec3(.135, .072, .038), grain.g);
      float gap = smoothstep(.488, .497, max(f.x, f.y));
      if (in_) { albedo = (dark > .5 ? walnut : maple)*(.86 + .28*luck.y)*(.86 + .22*pore.b)*(1. - .6*gap); rough = .3 + .14*pore.g; }
      else albedo *= .42*(1. - .7*smoothstep(.02, .005, abs(max(abs(vWorld.x), abs(vWorld.z)) - 4.12)));
    }`,
  });
  board.commit();
  const solids: Solids[] = [board], groups: Record<string, {part: Solids; index: number}[]> = {};
  for (const side of ['white', 'black'] as const) {
    const pale = side === 'white', color: V3 = pale ? hex('#c79a5e') : hex('#24130c'), skin = {...skins.wood(color), rough: pale ? 0.34 : 0.26, kind: 0}, list = sides[side];
    groups[side] = [];
    for (const man of [...new Set(list.map(([man]) => man))]) {
      const shop = createWorkshop(stage, {size: 1.4}), own = list.map((one, i) => [one, i] as const).filter(([one]) => one[0] === man);
      shop.turned(SHAPES[man], skin);
      if (man === 'knight') { shop.plate(HEAD, 0.24, skin); for (const s of [-1, 1]) shop.turned([[0.03, 0], [0.02, 0.012]], skins.plain([0.01, 0.008, 0.006], 0.2), {at: [0.13, 0.97, s * 0.12], up: [0, 0, s]}); }
      if (man === 'rook') for (let i = 0; i < 4; i += 1) shop.box([0.12, 0.13, 0.6], skins.plain([0.006, 0.004, 0.003], 1), {at: [0, 1.2, 0], turn: [0, (i * Math.PI) / 4 + 0.2, 0]});
      if (man === 'king') { shop.box([0.07, 0.27, 0.07], skin, {at: [0, 1.88, 0]}); shop.box([0.2, 0.07, 0.07], skin, {at: [0, 1.91, 0]}); }
      // 木纹顺着棋子往上走，车刀留下一圈圈细痕
      const part = shop.build({count: own.length, wear: 0.12, grime: 0.55, dust: 0, surface: /* glsl */ `{ vec4 g = noiseOn(vec3(vLocal.x*2.2, vLocal.y*.24, vLocal.z*2.2) + vPick.xyz*5., vec3(.7, .1, .7)), h = noiseOn(vec3(vLocal.x*9., vLocal.y*.8, vLocal.z*9.), vec3(.7, .1, .7)); albedo *= .62 + .62*g.g + .2*(h.b - .5); rough += .12*(h.g - .5); albedo *= 1. - .14*stripe(vLocal.y*26., .2)*fadeDetail(vLocal*26.); }`}) as Solids;
      own.forEach(([[, column, row], i], k) => { part.place(k, [column + 0.5, 0, row + 0.5], [1, 1, 1], [0, pale ? 0.3 : Math.PI + 0.4, 0]); groups[side]![i] = {part, index: k}; });
      part.commit();
      solids.push(part);
    }
  }
  return {
    solids, meshes: solids.map(one => one.mesh) as THREE.Object3D[],
    move(side: 'white' | 'black', i: number, at: V3, turn: V3 = [0, 0, 0]) { const {part, index} = groups[side]![i]!; part.place(index, at, [1, 1, 1], turn); },
    commit() { for (const one of solids) one.commit(); },
    dispose() { for (const one of solids) one.dispose(); },
  };
}
