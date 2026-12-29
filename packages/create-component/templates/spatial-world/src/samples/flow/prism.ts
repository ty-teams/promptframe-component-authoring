/**
 * 棱镜和它散出来的彩虹。玻璃是真的算光路：看进去，光折进去、在里面来回反射、再折出来，照见的是屋里的东西。
 *
 *   const prism = createPrism(stage, {center: [2, 0.35], turn: -0.425, room});      // turn 是光在玻璃里往哪个方向走（弧度，0 朝 +x，负的朝 -z）
 *   prism.meshes 放进 objects；每帧 prism.update({beam, fan, open})
 *   墙、桌子要接住彩虹：createSolids(stage, {…, declare: RAINBOW_GLSL, uniforms: prism.uniforms, surface: '… glow += albedo*rainbowOn(vWorld, n);'})
 *
 * 只要玻璃：拿 GLASS_GLSL，planes 换成别的凸多面体（水晶、冰块、玻璃砖）就行，每个面写朝外的方向和离原点多远。
 * 只要彩虹：拿 RAINBOW_GLSL 和 fan 那块网格，spectrum 是连着变的颜色，不分格。
 */
import type * as THREE from 'three';
import {AIR_GLSL} from '../../stage/air';
import type {Stage, V3} from '../../stage/types';

/** 玻璃柱：外接圆多大、多高、棱磨掉多少；光离桌面多高、有多宽 */
export const GLASS = {radius: 0.46, tall: 0.86, bevel: 0.016, foot: 0.03}, LEVEL = 0.44, SLIT = 0.026;
/** 光带多高：一开始 HIGH，每走远一个单位高出 OPEN */
const HIGH = 0.13, OPEN = 0.085;
/** 红和紫的折射率。真玻璃只差 0.02，彩虹会很窄，这里放大到看得清 */
const [RED, VIOLET] = [1.42, 1.6], MIDDLE = 1.5;

type P2 = [number, number];
const way = (a: number): P2 => [Math.cos(a), Math.sin(a)];
/** 平面上的折射。d 往前的方向，n 是迎着光的那面朝外的法线 */
const bend = ([x, y]: P2, [nx, ny]: P2, ratio: number): P2 => { const c = -(x * nx + y * ny), k = ratio * c - Math.sqrt(1 - ratio * ratio * (1 - c * c)); return [x * ratio + nx * k, y * ratio + ny * k]; };

/** 光路：从哪进、从哪出、红和紫各往哪走。都是俯视图上的 [x, z] */
export function lightPath(center: P2, turn: number) {
  const inward = way(turn), reach = GLASS.radius / 2 / Math.cos(Math.PI / 6), enter: P2 = [center[0] - inward[0] * reach, center[1] - inward[1] * reach];
  const tilt = Math.asin(MIDDLE / 2) - Math.PI / 6, coming = turn + tilt, front = way(turn + (Math.PI * 5) / 6), back = way(turn + Math.PI / 6);
  const out = (index: number) => {
    const inside = bend(way(coming), front, 1 / index), far = (GLASS.radius / 2 - ((enter[0] - center[0]) * back[0] + (enter[1] - center[1]) * back[1])) / (inside[0] * back[0] + inside[1] * back[1]);
    const leave: P2 = [enter[0] + inside[0] * far, enter[1] + inside[1] * far], gone = bend(inside, [-back[0], -back[1]], index);
    return {leave, turn: Math.atan2(gone[1], gone[0])};
  };
  const red = out(RED), violet = out(VIOLET), [a, b] = [way(red.turn), way(violet.turn)], across = a[0] * b[1] - a[1] * b[0], gap: P2 = [violet.leave[0] - red.leave[0], violet.leave[1] - red.leave[1]], u = (gap[0] * b[1] - gap[1] * b[0]) / across;
  /** 所有颜色好像都从这一点散开 */
  const from: P2 = [red.leave[0] + a[0] * u, red.leave[1] + a[1] * u];
  return {enter, coming, leave: out(MIDDLE).leave, from, red: red.turn, violet: violet.turn, skip: Math.hypot(out(MIDDLE).leave[0] - from[0], out(MIDDLE).leave[1] - from[1])};
}

export const RAINBOW_GLSL = /* glsl */ `
uniform vec4 uFanFrom;    // 从哪散开（x、z），离这一点多远才出玻璃，走到多远了
uniform vec4 uFanWay;     // 红、紫往哪走，张开几成，多亮
/** 0 是红，1 是紫，中间连着变 */
vec3 spectrum(float s){
  vec3 c = vec3(exp(-pow((s - .1)/.2, 2.)) + .34*exp(-pow((s - .98)/.14, 2.)), .92*exp(-pow((s - .42)/.19, 2.)), 1.15*exp(-pow((s - .77)/.2, 2.)));
  return c*smoothstep(-.12, .08, s)*(1. - smoothstep(.92, 1.14, s));
}
float fanTall(float y, float r){ return 1. - smoothstep(.55, 1.15, abs(y - ${LEVEL.toFixed(3)})/(${HIGH.toFixed(3)} + ${OPEN.toFixed(3)}*r)); }
/** 这一点照到什么颜色的光 */
vec3 rainbowOn(vec3 p, vec3 n){
  vec2 q = p.xz - uFanFrom.xy; float r = length(q); if (r > uFanFrom.w || r < uFanFrom.z) return vec3(0.);
  float s = (atan(q.y, q.x) - uFanWay.x)/(uFanWay.y - uFanWay.x), wide = max(uFanWay.z, .05);
  return spectrum((s - .5)/wide + .5)/wide*fanTall(p.y, r)*uFanWay.w/r*max(.12, dot(n, -vec3(q.x, 0., q.y)/r));
}
`;

/** 凸的玻璃块。planes 每个面：朝外的方向，离原点多远（世界坐标） */
const GLASS_GLSL = (faces: number) => /* glsl */ `
uniform vec4 uPlanes[${faces}];
vec3 room(vec3 from, vec3 d);
/** 从里面往外走，先碰到哪个面 */
float outward(vec3 o, vec3 d, out vec3 n){ float best = 1e6; n = vec3(0., 1., 0.); for (int i = 0; i < ${faces}; i++) { float c = dot(uPlanes[i].xyz, d); if (c > 1e-5) { float t = (uPlanes[i].w - dot(uPlanes[i].xyz, o))/c; if (t < best) { best = t; n = uPlanes[i].xyz; } } } return max(best, 0.); }
/** 从外面看过来，先碰到哪个面；没碰到返回负数 */
float inward(vec3 o, vec3 d, out vec3 n){ float near = -1e6, far = 1e6; n = vec3(0., 1., 0.); for (int i = 0; i < ${faces}; i++) { float c = dot(uPlanes[i].xyz, d), t = (uPlanes[i].w - dot(uPlanes[i].xyz, o))/(abs(c) < 1e-6 ? 1e-6 : c); if (c < 0.) { if (t > near) { near = t; n = uPlanes[i].xyz; } } else far = min(far, t); } return near < far ? near : -1.; }
float mirrored(float c, float index){ float a = (index - 1.)/(index + 1.); a *= a; return a + (1. - a)*pow(1. - clamp(c, 0., 1.), 5.); }
vec3 beamInside(vec3 o, vec3 d, float far);
/** 一种颜色的光进到玻璃里，最多碰四次壁再出来 */
vec3 through(vec3 p, vec3 d, vec3 n, float index, vec3 tint){
  vec3 r = refract(d, n, 1./index), o = p, m, sum = vec3(0.); float keep = 1.;
  for (int i = 0; i < 4; i++) {
    float far = outward(o, r, m);
    vec3 clear = exp(-tint*far);
    sum += keep*beamInside(o, r, far); keep *= dot(clear, vec3(.333));
    o += r*far;
    vec3 gone = refract(r, -m, index);
    float back = dot(gone, gone) < .01 ? 1. : mirrored(dot(gone, m), index);
    if (back < 1.) sum += keep*(1. - back)*room(o, gone)*clear/max(dot(clear, vec3(.333)), .01);
    keep *= back; if (keep < .02) break;
    r = reflect(r, -m);
  }
  return sum + keep*room(o, r)*.5;
}
`;

export function createPrism({three, air, noise}: Stage, {center, turn, wall, room}: {center: P2; turn: number; /** 墙在哪（z），光走到这里为止 */ wall: number; /** 屋里什么样：一段 GLSL，写 vec3 room(vec3 from, vec3 d) */ room: {declare: string; uniforms: Record<string, {value: unknown}>}}) {
  const path = lightPath(center, turn), {radius, tall, bevel, foot} = GLASS;
  // 三个大面、上下两面，棱都磨掉一条
  const corners = [90, 210, 330].map(a => turn + (a * Math.PI) / 180), sides = corners.map(a => a + Math.PI / 3), planes: THREE.Vector4[] = [];
  const face = (x: number, y: number, z: number, at: V3, back = 0) => { const n = new three.Vector3(x, y, z).normalize(); planes.push(new three.Vector4(n.x, n.y, n.z, n.x * at[0] + n.y * at[1] + n.z * at[2] - back)); };
  const on = (a: number, r: number, y: number): V3 => [center[0] + Math.cos(a) * r, y, center[1] + Math.sin(a) * r];
  for (const a of sides) for (const [up, y] of [[0, 0], [1, foot + tall], [-1, foot]] as const) face(Math.cos(a), up, Math.sin(a), on(a, radius / 2, y), up ? bevel * 0.7 : 0);
  for (const a of corners) face(Math.cos(a), 0, Math.sin(a), on(a, radius, 0), bevel * 1.3);
  face(0, 1, 0, [0, foot + tall, 0]); face(0, -1, 0, [0, foot, 0]);

  const far = 7, rainbow = {uFanFrom: {value: new three.Vector4(path.from[0], path.from[1], path.skip, 0)}, uFanWay: {value: new three.Vector4(path.red, path.violet, 1, 1)}}, uBeam = {value: new three.Vector2()};
  const line = (from: P2, to: P2) => new three.Vector4(from[0], from[1], to[0] - from[0], to[1] - from[1]), start: P2 = [path.enter[0] - Math.cos(path.coming) * 1.4, path.enter[1] - Math.sin(path.coming) * 1.4];
  const uniforms = {...air.uniforms, ...rainbow, ...room.uniforms, uNoise: {value: noise}, uBeam, uInside: {value: line(path.enter, path.leave)}, uOutside: {value: line(start, path.enter)}, uPlanes: {value: planes}};
  /** 一道竖着的薄光，眼睛斜着看过去有多亮。一道光就是一个竖着的面，算视线穿过它的那一点就够，不用一步步走，没有噪点 */
  const SHEET = /* glsl */ `
    uniform sampler2D uNoise; uniform vec2 uBeam; uniform vec4 uInside; uniform vec4 uOutside;
    float dusty(vec3 p){ return .62 + .76*texture2D(uNoise, p.xz*.21 + vec2(-uTime*.012, p.y*.4 + uTime*.006)).r*texture2D(uNoise, vec2(p.x*.9 - uTime*.02, p.y*1.3)).a*2.; }
    float sheet(vec3 o, vec3 d, vec4 line, float most, out float along){
      float long = length(line.zw); vec2 a = line.zw/long, m = vec2(-a.y, a.x); float c = dot(d.xz, m), t = dot(line.xy - o.xz, m)/(abs(c) < 1e-4 ? 1e-4 : c); vec3 p = o + d*t; along = dot(p.xz - line.xy, a)/long;
      if (t < 0. || t > most || along < 0. || along > 1.) return 0.;
      return (1. - smoothstep(.55, 1.15, abs(p.y - ${LEVEL.toFixed(3)})/${HIGH.toFixed(3)}))*dusty(p)*${SLIT.toFixed(3)}*1.77/max(abs(c), .14);
    }`;
  const common = `${AIR_GLSL}${RAINBOW_GLSL}${SHEET} varying vec3 vWorld;`, vertexShader = 'varying vec3 vWorld; void main(){ vec4 p = modelMatrix*vec4(position, 1.); vWorld = p.xyz; gl_Position = projectionMatrix*viewMatrix*p; }';

  const block = new three.CylinderGeometry(radius + 0.01, radius + 0.01, tall + 0.01, 3, 1);
  block.rotateY(-corners[0]! + Math.PI / 2).translate(center[0], foot + tall / 2, center[1]);
  const glass = new three.Mesh(block, new three.ShaderMaterial({
    uniforms, vertexShader, fragmentShader: /* glsl */ `${common}${GLASS_GLSL(planes.length)}${room.declare}
      vec3 beamInside(vec3 o, vec3 d, float far){ float along, a = sheet(o, d, uInside, far, along); return vec3(1., .93, .82)*a*uBeam.y*9.*step(along, uBeam.x*2. - 1.); }
      void main(){
        vec3 eye = cameraPosition, d = normalize(vWorld - eye), n; float t = inward(eye, d, n);
        if (t < 0.) discard;
        vec3 p = eye + d*t; float back = mirrored(-dot(d, n), 1.5);
        vec3 tint = vec3(.34, .1, .16);
        vec3 inside = vec3(through(p, d, n, 1.475, tint).r, through(p, d, n, 1.5, tint).g, through(p, d, n, 1.53, tint).b);
        // 光打进去、穿出来的地方，玻璃面上各亮一块
        vec2 q = p.xz - uInside.xy, w = p.xz - uInside.xy - uInside.zw; float tall_ = 1. - smoothstep(.5, 1.1, abs(p.y - ${LEVEL.toFixed(3)})/${HIGH.toFixed(3)});
        inside += vec3(1., .92, .8)*uBeam.y*tall_*(exp(-dot(q, q)*900.)*step(1., uBeam.x + .02) + .5*exp(-dot(w, w)*500.)*step(1.9, uBeam.x));
        gl_FragColor = vec4(throughAir(mix(inside, room(p, reflect(d, n)), back), eye, p), 1.);
      }`,
  }));
  const glow = {transparent: true, depthWrite: false, side: three.BackSide, blending: three.AdditiveBlending} as const;
  const slab = new three.BoxGeometry(1.42, 0.5, 0.4);
  slab.rotateY(-path.coming).translate((start[0] + path.enter[0]) / 2, LEVEL, (start[1] + path.enter[1]) / 2);
  const beam = new three.Mesh(slab, new three.ShaderMaterial({uniforms, vertexShader, ...glow, fragmentShader: `${common} void main(){ float along, a = sheet(cameraPosition, normalize(vWorld - cameraPosition), uOutside, 1e5, along); gl_FragColor = vec4(vec3(1., .9, .74)*a*uBeam.y*5.5*step(along, uBeam.x), 1.); }`}));
  // 彩虹经过的那一片空气：一块楔子，顶到墙为止
  const wedge: number[] = [], rows = 14;
  const flat = Array.from({length: rows + 1}, (_, i) => { const a = path.red - 0.09 + ((path.violet - path.red + 0.18) * i) / rows, r = Math.min(far, (wall + 0.004 - path.from[1]) / Math.sin(a)); return [path.from[0] + Math.cos(a) * r, path.from[1] + Math.sin(a) * r, HIGH * 1.2 + OPEN * 1.2 * r] as const; });
  const low = (y: number) => Math.max(0.004, y), tri = (...ps: V3[]) => ps.forEach(p => wedge.push(...p)), tip = [path.from[0], path.from[1]] as const;
  for (let i = 0; i < rows; i += 1) {
    const [a, b] = [flat[i]!, flat[i + 1]!], up = ([x, z, h]: readonly [number, number, number]): V3 => [x, LEVEL + h, z], down = ([x, z, h]: readonly [number, number, number]): V3 => [x, low(LEVEL - h), z];
    tri([tip[0], LEVEL + HIGH * 1.2, tip[1]], up(a), up(b), [tip[0], LEVEL - HIGH * 1.2, tip[1]], down(b), down(a), up(a), down(a), up(b), up(b), down(a), down(b));
  }
  const air_ = new three.BufferGeometry().setAttribute('position', new three.Float32BufferAttribute(wedge, 3)) as THREE.BufferGeometry;
  const fan = new three.Mesh(air_, new three.ShaderMaterial({uniforms, vertexShader, ...glow, side: three.DoubleSide, fragmentShader: /* glsl */ `${common}
    void main(){
      // 每种颜色是一个竖着的面，视线穿过它们一次，三十种颜色加起来。同一条视线上只让最靠后的那一面去算
      vec3 eye = cameraPosition, d = normalize(vWorld - eye), sum = vec3(0.); float here = length(vWorld - eye), shift = fract(52.9829189*fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
      if (gl_FrontFacing != ${'true'}) discard;
      for (int i = 0; i < 30; i++) {
        float s = -.1 + 1.2*(float(i) + shift)/30., a = mix(uFanWay.x, uFanWay.y, (s - .5)*max(uFanWay.z, .05) + .5); vec2 v = vec2(cos(a), sin(a)), m = vec2(-v.y, v.x);
        float c = dot(d.xz, m), t = dot(uFanFrom.xy - eye.xz, m)/(abs(c) < 1e-4 ? 1e-4 : c); vec3 p = eye + d*t; float r = dot(p.xz - uFanFrom.xy, v);
        if (t < 0. || r < uFanFrom.z || r > uFanFrom.w || p.y < 0. || p.z < ${wall.toFixed(3)}) continue;
        sum += spectrum(s)*fanTall(p.y, r)*dusty(p)*smoothstep(0., .25, r - uFanFrom.z + .1)/max(abs(c), .2);
      }
      gl_FragColor = vec4(sum*uFanWay.w*.0042, 1.);
    }`}));
  const meshes = [glass, beam, fan];
  meshes.forEach((mesh, i) => { mesh.frustumCulled = false; mesh.renderOrder = i ? 10 + i : 0; });
  return {
    meshes, path, start, uniforms: rainbow,
    /** beam 0 到 1 是光走到玻璃，1 到 2 是穿过玻璃；fan 是彩虹走出多远（世界单位）；open 张开几成；power 多亮 */
    update({beam: run, fan: gone, open, power}: {beam: number; fan: number; open: number; power: number}) {
      uBeam.value.set(run, power);
      rainbow.uFanFrom.value.w = gone > 0 ? path.skip + gone : 0; rainbow.uFanWay.value.z = open; rainbow.uFanWay.value.w = power * 5;
      beam.visible = run > 0; fan.visible = gone > 0;
    },
    dispose() { for (const mesh of meshes) { mesh.geometry.dispose(); mesh.material.dispose(); } },
  };
}
