/**
 * 海面上十几米到几厘米的碎浪，sea.ts 用，片子里不用管。
 *
 * 几十道浪一道道叠，看着像布上的花纹。这里是几万道，长短、方向、快慢都不一样，每一帧用快速傅里叶变换一次叠好，
 * 存成三张能接着铺的图：大的管十几米到三四米，中的管到半米，小的管到几厘米。海面上每一点查图就行。
 * 每道多高照真海来：短的比长的矮得多，陡却差不多；风越大越陡，半米以下的小浪是风一吹就起来的。水往浪尖上挤，所以浪头尖、浪谷平。
 */
import type * as THREE from 'three';
import {seededRandom} from './maths';
import type {Stage} from './types';

/** 每张图多少格见方。省着画的时候用后一个：浪还是同一批，只少了几厘米的皱纹，快四倍 */
const SIZES = [256, 128] as const, N = SIZES[0];
/** 三张图各铺多少米。互相不成倍数，重复的步子对不上 */
const SIDES = [163, 17.3, 2.3] as const;
/** 水往浪尖上挤多少。1 是正好把最陡的浪挤成尖 */
const LEAN = 1.05;
const f = (n: number) => (Number.isInteger(n) ? `${n}.` : n.toFixed(6));

export function createChop({three}: Pick<Stage, 'three'>, swell: {height: number; from: number; long: number}) {
  const random = seededRandom(733), {long} = swell, wind = 6.8 * Math.sqrt(swell.height), sides = [SIDES[0] * long, SIDES[1] * Math.min(1.25, long ** 0.4), SIDES[2]];
  const away = ((swell.from + 180) * Math.PI) / 180, way = [Math.sin(away), -Math.cos(away)] as const;

  // ------------------------------------------------------------ 每道浪起头多高。大小两端各一份：往前走的，和掉头走的那一半
  const full = Math.PI * 2;
  const normal = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(full * random());
  const tall = sides.map((side, layer) => {
    const step = full / side, low = layer ? (full / side) * 5 : full / (14 * long), high = layer < 2 ? (full / sides[layer + 1]!) * 5 : 1e9;
    const signed = (i: number) => (i < N / 2 ? i : i - N);
    const own = new Float32Array(N * N * 2);
    for (let y = 0; y < N; y += 1) for (let x = 0; x < N; x += 1) {
      const [kx, kz] = [signed(x) * step, signed(y) * step], k = Math.hypot(kx, kz), [a, b] = [normal(), normal()];
      if (k < low || k >= high || x === N / 2 || y === N / 2) continue;
      // 陡：波长每缩到一半，坡度的平方多出差不多一样多；一两厘米的小皱纹另有一份，风过了两三米每秒才有
      const steep = 0.0046 * (wind / 10) ** 0.6 + 0.0085 * Math.min(1.6, Math.max(0, (wind - 2) / 8)) * Math.exp(-(((Math.log(k / 330) / 0.85) ** 2) / 2));
      // 朝哪：长的多半顺着风，越短越散
      const narrow = 5 - 3 * Math.min(1, Math.max(0, Math.log(k / 0.5) / 3.2)), along = (kx * way[0] + kz * way[1]) / k;
      const spread = (Math.sqrt(Math.PI * (narrow + 0.25)) / full) * ((1 + along) / 2) ** narrow;
      const much = (Math.sqrt(steep * spread) / (k * k)) * step / 2 * Math.exp(-((k * 0.004) ** 2));
      own.set([a * much, b * much], (y * N + x) * 2);
    }
    return own;
  });
  const begins = SIZES.map(size => {
    const start = new Float32Array(size * 3 * size * 4), at = (i: number) => (i < size / 2 ? i : i - size + N) % N;   // 小图就是大图里最长的那些浪
    tall.forEach((own, layer) => {
      for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) {
        if (x === size / 2 || y === size / 2) continue;
        const [here, there] = [(at(y) * N + at(x)) * 2, (((N - at(y)) % N) * N + ((N - at(x)) % N)) * 2];
        start.set([own[here]!, own[here + 1]!, own[there]!, -own[there + 1]!], (y * size * 3 + layer * size + x) * 4);
      }
    });
    const begin = new three.DataTexture(start, size * 3, size, three.RGBAFormat, three.FloatType);
    begin.needsUpdate = true;
    return begin;
  });

  // ------------------------------------------------------------ 画布：两张来回倒的，三张叠好的（第一张是水面推到哪，第二张是坡度和坡度的平方）
  const draft = () => new three.WebGLRenderTarget(N * 3, N, {count: 2, type: three.FloatType, minFilter: three.NearestFilter, magFilter: three.NearestFilter, depthBuffer: false});
  const drafts = [draft(), draft()] as const;
  const sheets = sides.map(() => {
    const sheet = new three.WebGLRenderTarget(N, N, {count: 2, type: three.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: three.LinearMipmapLinearFilter, magFilter: three.LinearFilter, wrapS: three.RepeatWrapping, wrapT: three.RepeatWrapping});
    return sheet;
  });
  const size = {value: 0};
  const stage = (uniforms: Record<string, {value: unknown}>, body: string) => new three.ShaderMaterial({
    glslVersion: three.GLSL3, depthTest: false, depthWrite: false, uniforms: {...uniforms, N: size},
    vertexShader: 'void main(){ gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: /* glsl */ `
      layout(location = 0) out highp vec4 one; layout(location = 1) out highp vec4 two;
      uniform int N;
      vec2 times(vec2 a, vec2 b){ return vec2(a.x*b.x - a.y*b.y, a.x*b.y + a.y*b.x); }
      vec4 both(vec4 a, vec2 b){ return vec4(times(a.xy, b), times(a.zw, b)); }
      ${body}`,
  });
  /** 每道浪走到这一刻转到哪。八样东西两两叠在一个复数里：往两边推多少、多高、往两边多陡、挤得多紧 */
  const turn = stage({uStart: {value: null as THREE.Texture | null}, uSides: {value: new three.Vector3(...sides)}, uWhen: {value: 0}}, /* glsl */ `
    uniform highp sampler2D uStart; uniform vec3 uSides; uniform float uWhen;
    vec2 quarter(vec2 a){ return vec2(-a.y, a.x); }
    void main(){
      ivec2 q = ivec2(gl_FragCoord.xy); int which = q.x/N;
      vec2 n = vec2(q.x - which*N, q.y); n -= vec2(greaterThanEqual(n, vec2(N/2)))*float(N);
      vec2 k = n*6.283185307/uSides[which]; float l = max(length(k), 1e-5), fast = sqrt(9.81*l + 7.4e-5*l*l*l), c = cos(fast*uWhen), s = sin(fast*uWhen);   // 几厘米的浪靠水面绷着往回弹，越短反而越快
      vec4 h = texelFetch(uStart, q, 0);
      vec2 now = times(h.xy, vec2(c, -s)) + times(h.zw, vec2(c, s)), up = quarter(now);
      one = vec4(up*k.x/l + quarter(up*k.y/l), now + quarter(up*k.x));
      two = vec4(up*k.y + quarter(-now*k.x*k.x/l), -now*k.y*k.y/l + quarter(-now*k.x*k.y/l));
    }`);
  /** 四份并一份（128 不是 4 的几次方，最后一回两份并一份）。uLong：已经并好多长；uDown：横着还是竖着 */
  const merge = stage({uOne: {value: null as THREE.Texture | null}, uTwo: {value: null as THREE.Texture | null}, uLong: {value: 1}, uDown: {value: 0}, uFold: {value: 4}}, /* glsl */ `
    uniform highp sampler2D uOne; uniform highp sampler2D uTwo; uniform int uLong; uniform int uDown; uniform int uFold;
    void main(){
      ivec2 q = ivec2(gl_FragCoord.xy); int side = uDown == 1 ? 0 : (q.x/N)*N, at = uDown == 1 ? q.y : q.x - side, whole = uLong*uFold, in_ = at % whole, from = at/whole*uLong + in_ % uLong;
      float a = 6.283185307*float(in_)/float(whole); vec2 w = vec2(1., 0.), go = vec2(cos(a), sin(a));
      one = two = vec4(0.);
      for (int i = 0; i < uFold; i++) {
        int pick = from + i*(N/uFold); ivec2 spot = uDown == 1 ? ivec2(q.x, pick) : ivec2(side + pick, q.y);
        one += both(texelFetch(uOne, spot, 0), w); two += both(texelFetch(uTwo, spot, 0), w);
        w = times(w, go);
      }
    }`);
  const finish = stage({uOne: {value: null as THREE.Texture | null}, uTwo: {value: null as THREE.Texture | null}, uWhich: {value: 0}}, /* glsl */ `
    uniform highp sampler2D uOne; uniform highp sampler2D uTwo; uniform int uWhich;
    void main(){
      ivec2 q = ivec2(gl_FragCoord.xy) + ivec2(uWhich*N, 0); vec4 a = texelFetch(uOne, q, 0), b = texelFetch(uTwo, q, 0);
      float x = 1. + ${f(LEAN)}*b.y, z = 1. + ${f(LEAN)}*b.z, xz = ${f(LEAN)}*b.w, tight = x*z - xz*xz;
      vec2 slope = vec2(z*a.w - xz*b.x, x*b.x - xz*a.w)/max(tight, .3);
      one = vec4(${f(LEAN)}*a.x, a.z, ${f(LEAN)}*a.y, 0.); two = vec4(slope, dot(slope, slope), 0.);
    }`);
  const camera = new three.Camera(), scene = new three.Scene(), quad = new three.Mesh<THREE.PlaneGeometry, THREE.Material>(new three.PlaneGeometry(2, 2), turn);
  quad.frustumCulled = false;
  scene.add(quad);

  let when = NaN;
  return {
    uniforms: {
      uLiftA: {value: sheets[0]!.textures[0]!}, uLiftB: {value: sheets[1]!.textures[0]!},
      uTiltA: {value: sheets[0]!.textures[1]!}, uTiltB: {value: sheets[1]!.textures[1]!}, uTiltC: {value: sheets[2]!.textures[1]!},
    },
    /** 前面要先写好 uNoise */
    glsl: /* glsl */ `
uniform sampler2D uLiftA; uniform sampler2D uLiftB; uniform sampler2D uTiltA; uniform sampler2D uTiltB; uniform sampler2D uTiltC;
const float CHOP_ROUGH = ${f(Math.sqrt((0.003 + 0.00512 * wind) / 2))};   // 所有的浪合起来，波面大约往哪边都歪这么多
/** 一张图铺几十遍，从高处看就是一格一格的。按大片大片的花纹换着错开，交界的地方两份叠着过渡，起伏不减。room 是一片大概多少米 */
void apart(vec2 p, float room, out vec2 a, out vec2 b, out vec2 share){
  float n = textureLod(uNoise, p/(room*4.), 4.).r*7., k = floor(n), u = smoothstep(.2, .8, n - k);
  a = fract(vec2(k*.6180, k*.4142 + .3)); b = fract(vec2(k*.6180 + .6180, k*.4142 + .7142)); share = vec2(1. - u, u)/sqrt(1. - 2.*u + 2.*u*u);
}
/** 碎浪把水面推到哪。spacing 是网格多稀，盖不住的浪不算 */
vec3 chopLift(vec2 p, float spacing){
  vec2 a, b, share; float l = max(log2(spacing*float(textureSize(uLiftA, 0).x)/${f(sides[0]!)}) + .5, 0.);
  apart(p, 700., a, b, share);
  vec3 o = textureLod(uLiftA, p/${f(sides[0]!)} + a, l).xyz*share.x + textureLod(uLiftA, p/${f(sides[0]!)} + b, l).xyz*share.y;
  if (spacing < 1.5) { l = max(log2(spacing*float(textureSize(uLiftB, 0).x)/${f(sides[1]!)}) + .5, 0.); apart(p, 90., a, b, share); o += textureLod(uLiftB, p/${f(sides[1]!)} + a, l).xyz*share.x + textureLod(uLiftB, p/${f(sides[1]!)} + b, l).xyz*share.y; }
  return o;
}
vec3 tiltOf(sampler2D map, vec2 p, float side, float room, vec2 gx, vec2 gy){
  vec2 a, b, share; apart(p, room, a, b, share); p /= side; gx /= side; gy /= side;
  vec3 one = textureGrad(map, p + a, gx, gy).xyz, two = textureGrad(map, p + b, gx, gy).xyz; vec2 slope = one.xy*share.x + two.xy*share.y;
  return vec3(slope, max((one.z - dot(one.xy, one.xy))*share.x*share.x + (two.z - dot(two.xy, two.xy))*share.y*share.y, 0.));
}
/** 碎浪往两边多陡。gx、gy 是一个像素在水面上往两边各盖住多少米，盖不下的浪算进 lost；gust 是这一片风大风小 */
vec2 chopTilt(vec2 p, vec2 gx, vec2 gy, float gust, inout float lost){
  vec3 a = tiltOf(uTiltA, p, ${f(sides[0]!)}, 700., gx, gy), b = tiltOf(uTiltB, p, ${f(sides[1]!)}, 90., gx, gy), c = tiltOf(uTiltC, p, ${f(sides[2]!)}, 11., gx, gy);
  lost += .5*(a.z + gust*gust*(b.z + c.z));
  return a.xy + gust*(b.xy + c.xy);
}
`,
    /** 画海面之前调一次，同一刻只算一遍。small：省着画，用小图 */
    bake(renderer: THREE.WebGLRenderer, t: number, small: boolean) {
      const now = SIZES[small ? 1 : 0];
      if (t === when && now === size.value) return;
      if (now !== size.value) {
        size.value = now;
        turn.uniforms.uStart!.value = begins[small ? 1 : 0];
        for (const one of drafts) one.setSize(now * 3, now);
        for (const one of sheets) { one.textures[1]!.anisotropy = small ? 2 : 16; one.setSize(now, now); }   // 斜着看过去，一个像素在水面上是长长的一条，要多取几下
      }
      when = t;
      const previous = renderer.getRenderTarget();
      const draw = (material: THREE.Material, to: THREE.WebGLRenderTarget) => { quad.material = material; renderer.setRenderTarget(to); renderer.render(scene, camera); };
      const read = ({uniforms}: THREE.ShaderMaterial, from: THREE.WebGLRenderTarget) => { uniforms.uOne!.value = from.textures[0]; uniforms.uTwo!.value = from.textures[1]; };
      turn.uniforms.uWhen!.value = t;
      draw(turn, drafts[0]);
      let from = 0;
      for (const down of [0, 1]) for (let done = 1; done < now;) {
        const fold = Math.min(4, now / done);
        read(merge, drafts[from]!);
        merge.uniforms.uLong!.value = done;
        merge.uniforms.uDown!.value = down;
        merge.uniforms.uFold!.value = fold;
        draw(merge, drafts[from = 1 - from]!);
        done *= fold;
      }
      read(finish, drafts[from]!);
      sheets.forEach((sheet, i) => { finish.uniforms.uWhich!.value = i; draw(finish, sheet); });
      renderer.setRenderTarget(previous);
    },
    dispose() { quad.geometry.dispose(); for (const one of [...begins, ...drafts, ...sheets, turn, merge, finish]) one.dispose(); },
  };
}
