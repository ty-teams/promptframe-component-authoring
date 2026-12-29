/**
 * 手写的信：竖行信笺，字是一笔笔写上去的样子，近到能看见墨的浓淡，纸有折过的印子，四角微微翘着。
 *
 *   const letter = createLetter(three, {lines: ['见字如面', '灯油将尽，长话短说。'], sign: '冬夜 灯下', seal: '平安'});
 *   createSolids(stage, letter);              // 长 1、宽 0.8，平放，字头朝 -z；从右往左一行行读
 *
 * 字怎么像手写：照宋体写一遍，每个字歪一点、大小差一点；着色时笔画的边跟着噪声走，有的地方按得重、有的地方轻，墨干了边上颜色深。
 * 换成自己的信：改 lines，一行最多 15 个字，最多 7 行。便条、账本、菜单、地图上的字也用这个办法。
 */
import type * as THREE from 'three';
import {hex, mix, seededRandom} from '../../stage/maths';
import type {Matter} from '../../stage/solids';
import {paper} from '../../stage/surfaces';

/** 一共几列，一个字多大，天头和两边留多少。纸长 1 */
const ROWS = 8, EM = 0.047, TOP = 0.1, SIDE = 0.07, WIDE = 0.8;
const columnAt = (i: number) => WIDE - SIDE - ((i + 0.5) * (WIDE - SIDE * 2)) / ROWS;

export function createLetter(three: typeof THREE, {lines, sign, seal, seed = 7}: {lines: string[]; sign: string; seal: string; seed?: number}): Matter {
  const tall = 3072, wide = Math.round(tall * WIDE), canvas = new OffscreenCanvas(wide, tall), pen = canvas.getContext('2d', {willReadFrequently: true})!, random = seededRandom(seed);
  pen.fillStyle = pen.strokeStyle = '#fff'; pen.lineWidth = 3.5; pen.lineJoin = 'round'; pen.textAlign = 'center'; pen.textBaseline = 'middle';

  const write = (words: string, x: number, y: number, em: number) => {
    let at = y;
    for (const letter of words) {
      const stop = '，。、'.includes(letter), size = em * (stop ? 0.9 : mix(0.93, 1.08, random()));
      pen.save();
      pen.translate((x + (random() - 0.5) * 0.12 * em + (stop ? 0.5 * em : 0)) * tall, (at + (stop ? 0.05 : 0.5) * em) * tall);
      pen.rotate((random() - 0.62) * 0.1); pen.transform(1, -0.05, 0, 1, 0, 0);
      pen.font = `400 ${size * tall}px "Noto Serif CJK SC","Noto Serif SC",serif`;
      pen.fillText(letter, 0, 0); pen.strokeText(letter, 0, 0);
      pen.restore();
      at += letter === ' ' ? em * 0.6 : stop ? em * 0.62 : em * mix(1.03, 1.12, random());
    }
  };
  lines.forEach((line, i) => write(line, columnAt(i), TOP + (i ? 0.055 : 0), EM));
  write(sign, columnAt(ROWS - 1), 0.52, EM);
  const mark = {x: columnAt(ROWS - 1), y: 0.86, half: 0.034};
  pen.font = `700 ${mark.half * 0.94 * tall}px "Noto Serif CJK SC","Noto Serif SC",serif`;
  [...seal].forEach((letter, i) => pen.fillText(letter, mark.x * tall, (mark.y + (i - (seal.length - 1) / 2) * mark.half * 0.94) * tall));
  // 整张糊一点：边上有过渡，着色时才能随处加粗、变细。只在写完后糊一次，一个字一个字地糊要等二十秒
  pen.globalCompositeOperation = 'copy'; pen.filter = 'blur(2.2px)'; pen.drawImage(canvas, 0, 0);
  const pixels = pen.getImageData(0, 0, wide, tall).data, ink = new Uint8Array(wide * tall);
  for (let y = 0; y < tall; y += 1) for (let x = 0; x < wide; x += 1) ink[(tall - 1 - y) * wide + x] = pixels[(y * wide + x) * 4 + 3]!;
  const texture = new three.DataTexture(ink, wide, tall, three.RedFormat);
  Object.assign(texture, {unpackAlignment: 1, magFilter: three.LinearFilter, minFilter: three.LinearMipmapLinearFilter, generateMipmaps: true, anisotropy: 16, needsUpdate: true});

  // 折过两道，再摊平：折痕那里微微拱起，角翘着
  const geometry = new three.PlaneGeometry(WIDE, 1, 60, 90).rotateX(-Math.PI / 2), spot = geometry.getAttribute('position');
  for (let i = 0; i < spot.count; i += 1) {
    const x = spot.getX(i) / WIDE * 2, z = spot.getZ(i) * 2, fold = (at: number, up: number) => up * Math.exp(-Math.abs(z - at) * 7);
    spot.setY(i, 0.004 + fold(-0.36, 0.013) + fold(0.31, 0.009) + 0.03 * Math.max(0, Math.abs(x) - 0.62) ** 2 * (1 + 3 * Math.abs(z) ** 3) + 0.035 * Math.max(0, x * 0.5 + z * 0.8 - 0.95));
  }
  geometry.computeVertexNormals();
  const page = paper({color: hex('#9c8b66')});
  return {
    ...page, geometry, thin: true, uniforms: {uInk: {value: texture}}, declare: 'uniform sampler2D uInk;',
    surface: /* glsl */ `${page.surface}{
      vec2 q = vec2(vLocal.x + ${(WIDE / 2).toFixed(2)}, vLocal.z + .5);                                   // 从左上角量起
      vec4 slow = ownNoise(2.3), fast = ownNoise(11.), grit = ownNoise(30.);
      vec2 at = q + (vec2(slow.g, slow.b) - .5)*.0055 + (vec2(fast.g, fast.r) - .5)*.0014;                 // 笔画跟着手抖
      float dense = texture2D(uInk, vec2(at.x/${WIDE.toFixed(2)}, 1. - at.y)).r, blur = length(fwidth(at))*${tall.toFixed(1)};
      float press = .5 + .5*(fast.a - .5) + .35*(slow.a - .5), w = clamp(blur*.12, .1, .5);                 // 按得重的地方笔画粗
      float ink = mix(smoothstep(press - w, press + w, dense), dense, smoothstep(2., 5., blur)), rim = 1. - smoothstep(press, press + .4, dense);
      bool sealed = max(abs(q.x - ${mark.x.toFixed(4)}), abs(q.y - ${mark.y.toFixed(4)})) < ${mark.half.toFixed(4)};
      // 信笺：两道框，一列列细线，朱丝栏
      vec2 e = min(q - vec2(${SIDE.toFixed(3)}, ${(TOP - 0.03).toFixed(3)}), vec2(${(WIDE - SIDE).toFixed(3)}, .94) - q); float edge = min(e.x, e.y), one = ${((WIDE - SIDE * 2) / ROWS).toFixed(5)};
      float thread = abs(fract((q.x - ${SIDE.toFixed(3)})/one + .5) - .5)*one, soft = length(fwidth(q))*.7;
      float rule = max(max(1. - smoothstep(.0011, .0011 + soft, abs(edge)), (1. - smoothstep(.0005, .0005 + soft, abs(edge + .0065)))*.8), (1. - smoothstep(.0004, .0004 + soft, thread))*step(0., edge)*.75);
      albedo = mix(albedo, albedo*vec3(.78, .2, .13), rule*(.5 + .5*grit.g));
      vec3 dye = mix(vec3(.004, .006, .015), vec3(.014, .02, .042), clamp(fast.b*1.3 - .2, 0., 1.));         // 蓝黑墨水，浓的地方快成黑的
      if (sealed) { float worn = smoothstep(.2, .45, fast.g*.5 + grit.g*.5); albedo = mix(albedo, albedo*vec3(.72, .045, .025), (1. - ink)*worn*.95); }
      else { albedo = mix(albedo, dye*(1. - .5*rim), ink*(.9 + .1*rim)); rough -= .35*ink; }
      float crease = exp(-abs(vLocal.z + .18)*260.) + exp(-abs(vLocal.z - .155)*260.);
      albedo *= 1. - .12*crease*fast.g;
    }`,
  };
}
