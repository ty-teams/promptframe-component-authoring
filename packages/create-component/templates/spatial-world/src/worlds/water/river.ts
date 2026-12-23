/**
 * 河道。地形雕刻、水流方向、水滴路线、镜头轨道都用这同一条线，
 * 所以改一处弯道，山谷、水和镜头会一起改，不会穿山。
 *
 * d 是往下游走的距离（世界坐标里的 -z）。TS 和 GLSL 各写一份，算式必须一致。
 */
import {PLACES} from './story';
import {ease, mix, type V3} from '../../stage/maths';

const END_X = PLACES.sea[0];

/** 河心线在 d 处的左右位置 */
export const riverX = (d: number) =>
  mix(3.4 * Math.sin((d - 5) * 0.2) * ease(4, 14, d), END_X, ease(35, 47, d));

/** 河面半宽。峡谷里收窄，入海口放开。 */
export const riverHalfWidth = (d: number) => mix(1.25, 0.8, ease(8, 15, d)) + 11 * ease(33, 46, d) ** 2;

export const RIVER_GLSL = /* glsl */ `
float ease_(float a, float b, float x){ float t = clamp((x-a)/(b-a), 0., 1.); return t*t*(3.-2.*t); }
float riverX(float d){ return mix(3.4*sin((d-5.)*.2)*ease_(4.,14.,d), ${END_X.toFixed(3)}, ease_(35.,47.,d)); }
/** 水流方向（xz 平面），湖面上几乎不动 */
vec2 riverFlow(vec2 xz){
  float d = -xz.y;
  float slope = (riverX(d+.3) - riverX(d-.3))/.6;
  return normalize(vec2(slope, -1.)) * ease_(2., 9., d) * (1. - .75*ease_(38., 50., d));
}
`;

/** 从湖心到海上落点，按走过的路程取点。这样水滴和镜头的速度只由节拍决定，不受弯道影响。 */
export const riverRoute = (() => {
  const end = -PLACES.sea[2];
  const steps = 600;
  const lengths = [0];
  for (let i = 1; i <= steps; i += 1) {
    const d0 = ((i - 1) / steps) * end;
    const d1 = (i / steps) * end;
    lengths.push(lengths[i - 1]! + Math.hypot(d1 - d0, riverX(d1) - riverX(d0)));
  }
  const length = lengths[steps]!;
  const at = (travelled: number): V3 => {
    // 出了两头就沿 z 直着延长，镜头在水滴后面起步时会用到
    if (travelled <= 0) return [riverX(0), 0, -travelled];
    if (travelled >= length) return [riverX(end), 0, -(end + travelled - length)];
    let low = 0;
    let high = steps;
    while (high - low > 1) {
      const middle = (low + high) >> 1;
      if (lengths[middle]! <= travelled) low = middle;
      else high = middle;
    }
    const d = ((low + (travelled - lengths[low]!) / (lengths[high]! - lengths[low]!)) / steps) * end;
    return [riverX(d), 0, -d];
  };
  return {length, at};
})();
