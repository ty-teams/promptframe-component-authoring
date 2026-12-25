/**
 * 纸和字。每个世界从一张纸上长出来，又落回另一张纸，两张纸在交接的那一刻一模一样，所以换世界没有接缝。
 * 一个字宽是 1。纸的坐标：x 向右，y 向上，z 朝着读的人。
 */
import type * as THREE from 'three';
import {createSolids, type Solids} from '../../stage/solids';
import type {Stage, V3} from '../../stage/types';
import {GLYPHS} from './glyphs';

export const PAPER: V3 = [1.62, 1.55, 1.42];
export const INK: V3 = [0.022, 0.019, 0.018];
/** 整部片子只有光标是这个红 */
export const CINNABAR: V3 = [2.1, 0.07, 0.03];
/** 看整行字的时候，镜头离纸多远、视角多大 */
export const READ = {far: 10.6, fov: 36};

/** 字形轮廓变成几何体，正中心在原点 */
export function glyphGeometry(three: typeof THREE, char: string, depth: number, bevel: number, smooth = 6) {
  const path = new three.ShapePath();
  const tokens = GLYPHS[char]!.match(/[MLQCZ]|-?\d+(\.\d+)?/g)!;
  let i = 0;
  const x = () => (Number(tokens[i++]) - 500) / 1000;
  const y = () => (Number(tokens[i++]) - 380) / 1000;
  while (i < tokens.length) {
    const op = tokens[i++];
    if (op === 'M') path.moveTo(x(), y());
    else if (op === 'L') path.lineTo(x(), y());
    else if (op === 'Q') path.quadraticCurveTo(x(), y(), x(), y());
    else if (op === 'C') path.bezierCurveTo(x(), y(), x(), y(), x(), y());
  }
  return new three.ExtrudeGeometry(path.toShapes(false), {
    depth,
    curveSegments: smooth,
    bevelEnabled: bevel > 0,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelOffset: -bevel * 0.5,
    bevelSegments: 2,
  });
}

/** 吃光多少：0 是印刷品一样的平色，换世界的那一刻两边都是 0；1 是完全跟着场景的光 */
const FLAT = 'metal = 1. - uLit; rough = mix(1., rough, uLit);';

/** 一行字：每个位置放几个备选的字，按需要显示 */
export function createLine(stage: Stage, slots: string[][]) {
  const {three} = stage;
  const lit = {value: 0};
  const middle = (slots.length - 1) / 2;
  const glyphs = slots.flatMap((chars, slot) =>
    chars.map(char => {
      const solid = createSolids(stage, {
        geometry: glyphGeometry(three, char, 0.006, 0),
        color: INK,
        roughness: 0.7,
        uniforms: {uLit: lit, uShow: {value: 1}},
        declare: 'uniform float uLit; uniform float uShow;',
        surface: `${FLAT} glow = albedo*(1. - uLit); albedo *= uLit;`,
      });
      solid.place(0, [slot - middle, 0, 0.002]);
      return {slot, char, solid};
    }),
  );
  return {
    lit,
    solids: glyphs.map(one => one.solid),
    /** 每个位置现在是哪个字，空着写 '' */
    set(now: string[]) {
      for (const one of glyphs) one.solid.mesh.visible = now[one.slot] === one.char;
    },
  };
}

/** 墨从「星」字往外洇，洇透的地方就是星空 */
const MELT = /* glsl */ `
      vec4 e = homeNoise(.045), f = homeNoise(.31); float edge = length(vHome.xy - vec2(2., 0.)) + (e.g - .5)*(1.2 + .5*max(uHole, 0.)) + (f.g - .5)*(.35 + .045*max(uHole, 0.)) - uHole;
      if (edge < 0.) discard;
      float wide = .5 + .09*max(uHole, 0.); float ink = exp(-edge/wide*1.7)*step(-8., uHole), ember = exp(-edge/wide*22.)*step(-8., uHole)*smoothstep(1.4, 5., uHole);
      glow = mix(glow, vec3(.010, .013, .045), smoothstep(.06, .5, ink)) + vec3(1.5, .75, .22)*ember; albedo *= 1. - ink;`;

/** 一张纸。wide、tall 是纸有多大 */
export function createPaper(
  stage: Stage,
  wide: number,
  tall: number,
  thick = 0.05,
  /** 世界里的灯给它多少光 */ warm: V3 = [0, 0, 0],
  /** 纸会从星字那里化开一个洞 */ melts = false,
) {
  const {three} = stage;
  const lit = {value: 0};
  const hole = {value: -9};
  const solid: Solids = createSolids(stage, {
    geometry: new three.BoxGeometry(wide, tall, thick).translate(0, 0, -thick / 2),
    color: [0.86, 0.82, 0.74],
    roughness: 0.92,
    uniforms: {uLit: lit, uHole: hole, uPaper: {value: new three.Vector3(...PAPER)}, uWarm: {value: new three.Vector3(...warm)}},
    declare: 'uniform float uLit; uniform vec3 uPaper; uniform vec3 uWarm; uniform float uHole;',
    surface: `vec4 a = homeNoise(.23), b = homeNoise(1.9); float grain = .965 + .05*a.g + .03*b.b;
      ${FLAT} albedo *= grain; glow = uPaper*grain*(1. - uLit) + albedo*uWarm*uLit; albedo *= uLit;${melts ? MELT : ''}`,
  });
  return {lit, hole, solid};
}
