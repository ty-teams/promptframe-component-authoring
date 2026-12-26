/** 小人的脸：眼睛、眉毛、嘴画在头上，几个数就能变表情。actor.ts 用，平时不用看。 */
import type {V3} from './maths';

/** 一张脸此刻的样子。眉：抬多高、往里往上斜多少；眼：睁多大、下眼皮托起多少；嘴：半宽、嘴角翘多少、张多大、圆不圆 */
export type Face = {rise: number; slant: number; wide: number; squint: number; mouth: [number, number, number, number]};
export type Mood = 'calm' | 'happy' | 'worried' | 'surprised';
export const MOODS: Record<Mood, Face> = {
  calm: {rise: 0, slant: 0, wide: 0, squint: 0, mouth: [0.17, 0.05, 0, 0]},
  happy: {rise: 0.06, slant: 0.05, wide: 0.07, squint: 0.3, mouth: [0.24, 0.11, 0.13, 0]},
  worried: {rise: 0.03, slant: 0.6, wide: 0, squint: 0.05, mouth: [0.14, -0.08, 0, 0]},
  surprised: {rise: 0.16, slant: 0.06, wide: 0.2, squint: 0, mouth: [0.105, 0, 0.13, 1]},
};
export const mixFace = (parts: [Face, number][]): Face => {
  const total = parts.reduce((all, [, w]) => all + w, 0) || 1;
  const of = (pick: (face: Face) => number) => parts.reduce((all, [face, w]) => all + pick(face) * w, 0) / total;
  return {rise: of(f => f.rise), slant: of(f => f.slant), wide: of(f => f.wide), squint: of(f => f.squint), mouth: [0, 1, 2, 3].map(i => of(f => f.mouth[i]!)) as Face['mouth']};
};

/** 自己写的起伏：h 是高出表面多少（世界单位） */
export const RAISED = /* glsl */ `
  vec3 raised(vec3 n, float h){
    vec3 dx = dFdx(vWorld), dy = dFdy(vWorld), a = cross(dy, n), b = cross(n, dx);
    float det = dot(dx, a);
    vec3 tilt = sign(det)*(dFdx(h)*a + dFdy(h)*b)/(abs(det) + 1e-12);
    return normalize(n - tilt*inversesqrt(1. + .35*dot(tilt, tilt)));
  }
  /** 罗纹：around 是绕了几圈的角度，远得看不清时自己淡掉 */
  vec3 ribbed(vec3 n, float around, float high){
    vec3 dx = dFdx(vWorld), dy = dFdy(vWorld), a = cross(dy, n), b = cross(n, dx);
    float det = dot(dx, a), step_ = -sin(around)*high*fadeDetail(around/6.2832);
    vec3 tilt = sign(det)*step_*(dFdx(around)*a + dFdy(around)*b)/(abs(det) + 1e-12);
    return normalize(n - tilt*inversesqrt(1. + .5*dot(tilt, tilt)));
  }`;

export const FACE = {
  declare: /* glsl */ `
    uniform vec4 uSkull; uniform vec3 uBrowColor; uniform vec3 uIris; uniform vec2 uGaze; uniform vec2 uLid; uniform vec4 uBrow; uniform vec4 uMouth;
    ${RAISED}
    float oval(vec2 p, vec2 r){ return (length(p/r) - 1.)*min(r.x, r.y); }`,
  surface: /* glsl */ `{
    vec4 hand = ownNoise(3.2);
    vec3 q = (vLocal - uSkull.xyz)/uSkull.w;
    albedo *= .88 + .24*hand.r;
    rough -= .1*smoothstep(.45, .75, hand.g);
    n = ownBump(ownBump(n, 3., .0022), 18., .0002);
    // 脸上的坐标：横着绕头走，竖着就是高度，半个头高是 1
    vec2 f = vec2(atan(q.x, q.z)*.88, q.y);
    float front = step(0., q.z), aa = max(length(vec2(length(dFdx(q)), length(dFdy(q))))*.75, .002);
    float side = f.x < 0. ? -1. : 1.;
    #define MASK(d) (front*clamp(.5 - (d)/aa, 0., 1.))
    // 腮红和鼻尖
    albedo = mix(albedo, albedo*vec3(1.12, .66, .6), front*.75*exp(-dot(vec2(abs(f.x) - .6, (f.y + .36)*1.2), vec2(abs(f.x) - .6, (f.y + .36)*1.2))*16.));
    albedo = mix(albedo, albedo*vec3(1.08, .74, .68), .6*smoothstep(.16, .05, length(q - vec3(0., -.17, .98))));
    albedo = mix(albedo, albedo*vec3(1.05, .78, .72), .5*smoothstep(.86, .98, abs(q.x))*step(q.z, .3));

    // 眼睛
    vec2 e = vec2(abs(f.x) - .355, f.y + .015), r = vec2(.128, .165)*(1. + uBrow.z);
    float eye = oval(e, r);
    float blink = side > 0. ? uLid.x : uLid.y;
    float lid = mix(r.y*(.66 + 2.*uBrow.z), -r.y*.62, blink) - .3*e.x*uBrow.y*(1. - blink) - e.x*e.x*mix(1.6, -2.4, blink);
    float low = -r.y + r.y*1.15*uBrow.w - e.x*e.x*4.*uBrow.w;
    float seen = max(max(eye, e.y - lid), low - e.y);
    vec2 p = e - vec2(uGaze.x*side*.052, uGaze.y*.06);
    float ball = length(p) - .106;
    vec3 white = vec3(.8, .77, .72)*(.75 + .25*smoothstep(r.y, -.2*r.y, e.y - lid + r.y));
    vec3 iris = mix(uIris, uIris*.25, smoothstep(.0, .055, p.y + .02));
    vec3 inner = mix(white, mix(iris, vec3(.012), clamp(.5 - (length(p) - .058)/aa, 0., 1.)), clamp(.5 - ball/aa, 0., 1.));
    float on = MASK(seen), lidded = MASK(eye)*(1. - on);
    albedo = mix(albedo, albedo*vec3(.9, .78, .74), lidded);
    albedo = mix(albedo, inner, on);
    rough = mix(rough, .16, on);
    glow += on*vec3(.85)*clamp(.5 - (length(vec2(p.x*side + .034, p.y - .042)) - .023)/aa, 0., 1.);   // 眼里的一点光，两只眼都在同一侧
    albedo = mix(albedo, vec3(.03, .014, .01), MASK(max(abs(e.y - lid) - .014, eye - .008)));
    float puff = .05*smoothstep(.03, -.05, eye);

    // 眉毛：里头粗，外头细
    vec2 b = vec2(abs(f.x) - .36, f.y - .285 - uBrow.x);
    float tilt = -uBrow.y*.75 - .1;
    b = mat2(cos(tilt), -sin(tilt), sin(tilt), cos(tilt))*b;
    b.y += b.x*b.x*1.6;
    float brow = length(vec2(max(abs(b.x) - .125, 0.), b.y)) - mix(.036, .02, smoothstep(-.12, .13, b.x));
    albedo = mix(albedo, uBrowColor*(.8 + .4*ownNoise(30.).b), MASK(brow));
    rough = mix(rough, .8, MASK(brow));
    puff += .035*smoothstep(.012, -.03, brow);

    // 嘴
    vec2 m = vec2(f.x, f.y + .52);
    float x = m.x/uMouth.x, bow = sqrt(max(1. - mix(x*x*x*x, x*x, uMouth.w), 0.)), mid = uMouth.y*(x*x - .45);
    float up = mid + uMouth.z*uMouth.w*bow, down = mid - uMouth.z*bow;
    float line = length(vec2(max(abs(m.x) - uMouth.x, 0.), m.y - clamp(m.y, min(down, up), up))) - .013;
    albedo = mix(albedo, vec3(.1, .018, .014), MASK(line));
    float tongue = max(line + .022, oval(vec2(m.x, m.y - mid + uMouth.z*.95), vec2(uMouth.x*.62, uMouth.z*.55 + .001)));
    albedo = mix(albedo, vec3(.42, .075, .06), MASK(tongue)*smoothstep(.04, .1, uMouth.z)*(1. - uMouth.w));
    rough = mix(rough, .4, MASK(line));
    n = raised(n, puff*uSkull.w*vUnit*front);
  }`,
};
/** 衣服默认的料子：和黏土一样捏得不平，但没有烧出来的黑点，多一层细细的绒 */
export const wool = ({color, scale = 1}: {color: V3; scale?: number}) => ({
  color, roughness: 0.95,
  surface: /* glsl */ `{
    vec4 hand = ownNoise(${(0.7 * scale).toFixed(3)}), nap = ownNoise(${(9 * scale).toFixed(3)});
    albedo *= (.8 + .34*hand.r)*(.86 + .3*nap.b);
    float edge = 1. - max(dot(n, normalize(cameraPosition - vWorld)), 0.);
    albedo *= 1. + .5*edge*edge*edge;
    n = ownBump(ownBump(n, ${(0.9 * scale).toFixed(3)}, ${(0.01 / scale).toFixed(5)}), ${(9 * scale).toFixed(3)}, ${(0.004 / scale).toFixed(5)});
  }`,
});
export const skinTone = (color: V3) => ({color, roughness: 0.78, through: color.map(c => c * 0.3) as V3});
