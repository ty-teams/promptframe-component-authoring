/**
 * 一大群：几千几万个同样的东西一起动，镜头从里面穿过去。鸟群、鱼群、一群蝙蝠、满天的灯，远看是一整个活物，近看一只一只都对。
 *
 *   const SWARM = flockOf({count: 12000, size: [42, 12, 22], gap: 1.6, first: [5, -3, 16], travel: s => [9*s, 30, 0], turn: {when: 6.5, by: [-9, 5, -6], speed: 26}});
 *   SWARM.where(i, s)            // 第 i 只在 s 这一刻的位置。镜头要跟着谁、谁离谁近，都用它问；可以在 createPath 里用
 *   SWARM.nearest(i, s, 7)       // 这一刻离它最近的七只，由近到远
 *   const flock = createSwarm(stage, SWARM, {near: birdShape(three), color: hex('#221f26')});      objects 里放 ...flock.meshes
 *   flock.update(s, eye, i => i === SWARM.first ? 1 : 0);                                          // 每帧。最后一项是谁在发亮、多亮，不写就没有
 *
 * s 是这一群自己的时间，不必等于片子的时间：让它慢下来、停住，整群就定在半空，镜头还能在里面走；再放开，接着飞。
 *
 * 像一群活的，靠这几样：
 *   排   一格一只，各自偏开一点。偏得比半格少，怎么扭都不会撞上，也看不出格子
 *   扭   整群一起慢慢揉（sway），相邻的几乎一样、远处的不一样，所以忽密忽疏。每只再各自晃一点点
 *   传   turn 是一次转弯：first 先转，离它越远晚得越多，一秒传 speed 米。真的椋鸟一秒传二十到四十米，比飞得快；传到哪儿，哪儿先挤紧再散开，像一道浪
 *   朝向 从自己的速度和拐弯算出来，拐得越急身子侧得越多，一侧过来颜色就变，远看就是一条暗带扫过去
 * 近的画细，远的只剩十来个三角；比两个像素还小的，照盖住多少化进天里，不闪。镜头钻进去时，贴脸的几只自己往边上让。
 * 量过：三万只加水面倒影，1080p、几年前的游戏显卡，整帧 6 到 8 毫秒；停在群里再开虚焦，整帧 11 毫秒。嫌慢先减 count，再把 detail 写小。
 *
 * 换成别的东西：near、far 传自己的几何体，头朝 -z，按米写。会扇的那一片带上 aWing（离身子多远，贴身的写 0），不带就不扇。
 */
import type * as THREE from 'three';
import {AIR_GLSL, DICE_GLSL} from './air';
import {add, clamp01, scale, seededRandom, type V3} from './maths';
import type {Stage} from './types';

export type Flock = ReturnType<typeof flockOf>;
const [STEPS, EARLY] = [512, 6];
/** 整群怎么揉：三个方向各由另外两个方向推着走。JS 和着色器各写一遍，改要一起改 */
const swayed = ([x, y, z]: V3, s: number, much: number): V3 => [
  much * (7 * Math.sin(z * 0.075 + s * 0.42) + 3 * Math.sin(y * 0.19 - s * 0.61 + 1)), much * (4.5 * Math.sin(x * 0.062 - s * 0.55) + 2.4 * Math.sin(z * 0.12 + s * 0.8 + 2)), much * (6 * Math.sin(x * 0.055 + s * 0.37 + 4) + 2.5 * Math.sin(y * 0.21 + s * 0.5)),
];
const SWAY = /* glsl */ `vec3 swayed(vec3 h, float s, float much){ return much*vec3(7.*sin(h.z*.075 + s*.42) + 3.*sin(h.y*.19 - s*.61 + 1.), 4.5*sin(h.x*.062 - s*.55) + 2.4*sin(h.z*.12 + s*.8 + 2.), 6.*sin(h.x*.055 + s*.37 + 4.) + 2.5*sin(h.y*.21 + s*.5)); }`;

/** 排好一群，说好怎么飞。只有数，没有画面，createPath 里也能用 */
export function flockOf({count, size, gap, first, travel, sway = 1, turn, lasts = 30, seed = 7}: {
  count: number; /** 长、高、宽的一半，米 */ size: V3; /** 相邻两只离多远，米 */ gap: number;
  /** 谁先转：写它在群里的位置（相对正中），取离得最近的那一只 */ first: V3;
  /** 整群的正中在哪，s 是这群自己的时间 */ travel(s: number): V3; /** 揉得多厉害 */ sway?: number;
  /** 转弯：第几秒起，速度变多少（米每秒），一秒往外传多少米，每只用几秒转完 */ turn?: {when: number; by: V3; speed: number; takes?: number};
  /** 一共要飞多少秒 */ lasts?: number; seed?: number;
}) {
  const random = seededRandom(seed), cells: {at: V3; far: number}[] = [], reach = size.map(one => Math.ceil((one * 1.5) / gap));
  for (let i = -reach[0]!; i <= reach[0]!; i += 1) for (let j = -reach[1]!; j <= reach[1]!; j += 1) for (let k = -reach[2]!; k <= reach[2]!; k += 1) {
    const at = [i + (j & 1) * 0.5, j, k + (j & 1) * 0.5].map(x => (x + (random() - 0.5) * 0.62) * gap) as V3, [x, y, z] = at.map((one, axis) => one / size[axis]!) as V3;
    // 边上不齐：几个大波纹决定哪边鼓出去、哪边拖一条尾巴，再掉几只散的
    const edge = 1 + 0.24 * Math.sin(x * 3.1 + z * 2.2) + 0.16 * Math.sin(z * 5.3 - y * 2.9 + 1) + 0.12 * Math.sin(x * 7.7 + 2);
    cells.push({at, far: Math.hypot(x, y * (1 + 0.35 * x), z) / edge + 0.3 * random() ** 6});
  }
  const homes = cells.sort((a, b) => a.far - b.far).slice(0, count).map(one => one.at);
  let lead = 0; homes.forEach((at, i) => { if (Math.hypot(...add(at, scale(first, -1))) < Math.hypot(...add(homes[lead]!, scale(first, -1)))) lead = i; });
  const {when, by, speed, takes} = {takes: 0.9, ...(turn ?? {when: 1e6, by: [0, 0, 0] as V3, speed: 30})};
  /** 转弯带来的位移：速度在 takes 秒里匀匀地加上去 */
  const pushed = (s: number) => { const u = s - when; return u <= 0 ? 0 : u < takes ? (u * u) / 2 / takes : u - takes / 2; };
  const delay = homes.map(at => Math.hypot(...add(at, scale(homes[lead]!, -1))) / speed);
  const dice = homes.map(() => [random(), random(), random(), random()] as const), shaken = ([a, b, c]: readonly number[], s: number): V3 => [0.16 * Math.sin(s * 2.3 + a! * 6.283), 0.16 * Math.sin(s * 2.9 + b! * 6.283), 0.16 * Math.sin(s * 2.1 + c! * 6.283)];
  let [last, middle]: [number, V3] = [NaN, [0, 0, 0]];   // 一帧里要问几千次，正中在哪只算一次
  const where = (i: number, s: number): V3 => {
    if (s !== last) { last = s; middle = travel(s); }
    const home = homes[i]!, [x, y, z] = swayed(home, s, sway), [a, b, c] = shaken(dice[i]!, s), k = pushed(s - delay[i]!);
    return [middle[0] + home[0] + x + a + by[0] * k, middle[1] + home[1] + y + b + by[1] * k, middle[2] + home[2] + z + c + by[2] * k];
  };
  return {
    homes, dice, delay, gap, first: lead, where, travel, lasts, sway, by, when, takes, size,
    nearest(i: number, s: number, many: number) {
      const me = where(i, s), near: {i: number; far: number}[] = [];
      homes.forEach((_, k) => { if (k !== i && Math.hypot(...add(homes[k]!, scale(homes[i]!, -1))) < Math.cbrt(many) * gap * 3) near.push({i: k, far: Math.hypot(...add(where(k, s), scale(me, -1)))}); });
      return near.sort((a, b) => a.far - b.far).slice(0, many).map(one => one.i);
    },
  };
}

/** 一只椋鸟大小的鸟，头朝 -z：身子、嘴、尾巴和两只翅膀。long 是身长，米 */
export function birdShape(three: typeof THREE, long = 0.215) {
  const [spot, wing, faces]: [number[], number[], number[]] = [[], [], []], k = long / 0.215;
  const put = (x: number, y: number, z: number, far = 0, part = 0, v = 0) => { spot.push(x * k, y * k, z * k); wing.push(far * k, part, v); return spot.length / 3 - 1; };
  const sheet = (rows: number[][]) => rows.forEach((row, i) => row.forEach((at, j) => { if (i && j) { const [a, b, c] = [rows[i - 1]![j]!, row[j - 1]!, rows[i - 1]![j - 1]!]; faces.push(at, a, b, b, a, c); } }));
  // 身子一圈一圈：离头多远、半宽、半高、中线多高。part 0 身子，1 翅膀，2 尾巴，3 嘴，4 眼睛那一圈
  const RINGS = [[-0.112, 0.001, 0.001, 0.002], [-0.1, 0.0032, 0.003, 0.003], [-0.086, 0.0068, 0.0065, 0.005], [-0.078, 0.013, 0.0125, 0.007], [-0.066, 0.0168, 0.0165, 0.008], [-0.05, 0.0175, 0.018, 0.005], [-0.03, 0.0245, 0.0265, 0.001], [0, 0.0275, 0.03, -0.002], [0.03, 0.0225, 0.0235, 0], [0.056, 0.0125, 0.0125, 0.003], [0.074, 0.005, 0.005, 0.004]];
  sheet(RINGS.map(([z, wide, tall, up], i) => Array.from({length: 13}, (_, j) => { const a = (j / 12) * Math.PI * 2; return put(wide! * Math.sin(a), up! + tall! * Math.cos(a), z!, 0, i < 2 ? 3 : 0, (z! + 0.1) / 0.18); })));
  sheet([0.05, 0.075, 0.104].map((z, i) => Array.from({length: 7}, (_, j) => { const a = j / 3 - 1; return put(a * (0.009 + 0.009 * i), 0.005 - 0.002 * a * a, z + (i === 2 ? -0.004 * (1 - a * a) : 0), 0, 2, i / 2); })));
  // 翅膀：离根多远、前缘、后缘。尖而短，像一只飞镖
  const ROWS = [[0, -0.046, 0.034], [0.03, -0.054, 0.032], [0.06, -0.06, 0.03], [0.085, -0.056, 0.032], [0.11, -0.042, 0.034], [0.135, -0.022, 0.037], [0.155, 0, 0.039], [0.17, 0.02, 0.042], [0.178, 0.036, 0.043]];
  for (const side of [-1, 1]) sheet(ROWS.map(([far, lead, trail]) => Array.from({length: 7}, (_, j) => { const v = j / 6; return put(side * 0.014, 0.012 + 0.009 * Math.sin(Math.PI * Math.min(1, v * 1.3) ** 0.8) * (1 - far! / 0.2), lead! + (trail! - lead!) * v, side * (far! + 1e-4), 1, v); })));
  return shape(three, spot, wing, faces);
}
/** 远处那一只：一根梭子加两只折着的翅膀 */
function dart(three: typeof THREE, long = 0.215) {
  const [spot, wing]: number[][] = [[], []], k = long / 0.215, put = (x: number, y: number, z: number, far = 0) => { spot.push(x * k, y * k, z * k); wing.push(far * k, far ? 1 : 0, 0.5); };
  put(0, 0.004, -0.11); put(0.022, 0.012, -0.01); put(-0.022, 0.012, -0.01); put(0, -0.026, -0.01); put(0, 0.004, 0.104);
  const faces = [0, 2, 1, 0, 1, 3, 0, 3, 2, 4, 1, 2, 4, 3, 1, 4, 2, 3];
  for (const side of [-1, 1]) { const at = spot.length / 3; put(side * 0.014, 0.014, -0.05, side * 1e-4); put(side * 0.014, 0.014, 0.034, side * 1e-4); put(side * 0.014, 0.014, -0.057, side * 0.085); put(side * 0.014, 0.014, 0.032, side * 0.085); put(side * 0.014, 0.014, 0.04, side * 0.178); faces.push(at, at + 1, at + 2, at + 2, at + 1, at + 3, at + 2, at + 3, at + 4); }
  return shape(three, spot, wing, faces);
}
function shape(three: typeof THREE, spot: number[], wing: number[], faces: number[]) {
  const geometry = new three.BufferGeometry();
  geometry.setAttribute('position', new three.Float32BufferAttribute(spot, 3)); geometry.setAttribute('aWing', new three.Float32BufferAttribute(wing, 3)); geometry.setIndex(faces);
  return geometry;
}

export function createSwarm({three, air}: Stage, flock: Flock, {near, far = dart(three), color = [0.016, 0.014, 0.02], shine = [2.6, 1.25, 0.32], beats = 7, detail = 8, big = 1, paint = ''}: {
  near: THREE.BufferGeometry; far?: THREE.BufferGeometry; color?: V3; /** 轮到它转、或者点到它的时候发什么光 */ shine?: V3;
  /** 一秒扇几下 */ beats?: number; /** 离镜头多少米以内画细的 */ detail?: number; /** 放大几倍 */ big?: number;
  /** 近处那只的花纹，一段 GLSL：改 albedo、gloss，还有 edge（发亮的时候哪儿亮，0 到 1；别整只都亮，像塑料片）。能读 vWing（离身子多远、哪一块、前后），vBody（自己身上的位置），vDice */ paint?: string;
}) {
  const {homes, dice, delay, by, when, takes, lasts, travel, size} = flock;
  const table = new Float32Array(STEPS * 4);
  for (let i = 0; i < STEPS; i += 1) table.set([...travel(-EARLY + ((lasts + EARLY) * i) / (STEPS - 1)), 1], i * 4);
  const route = new three.DataTexture(table, STEPS, 1, three.RGBAFormat, three.FloatType); route.needsUpdate = true;
  const uniforms = {
    ...air.uniforms, uRoute: {value: route}, uS: {value: 0}, uEye: {value: new three.Vector3()}, uTurn: {value: new three.Vector4(...by, when)}, uSpan: {value: new three.Vector3(lasts, takes, flock.sway)},
    uSize: {value: new three.Vector3(...size)}, uBeat: {value: beats * 6.2832}, uDetail: {value: detail}, uBig: {value: big}, uTone: {value: new three.Vector3(...color)}, uShine: {value: new three.Vector3(...shine)}, uTall: {value: 1080},
  };
  const material = (close: boolean) => new three.ShaderMaterial({
    uniforms, side: three.DoubleSide, defines: close ? {CLOSE: ''} : {},
    vertexShader: /* glsl */ `
      ${AIR_GLSL} ${SWAY}
      attribute vec3 aWing; attribute vec4 aHome; attribute vec4 aDice; attribute float aLit;
      uniform sampler2D uRoute; uniform float uS; uniform vec3 uEye; uniform vec4 uTurn; uniform vec3 uSpan; uniform vec3 uSize; uniform float uBeat; uniform float uDetail; uniform float uBig; uniform float uTall;
      varying vec3 vWorld; varying vec3 vN; varying vec3 vWing; varying vec3 vBody; varying vec4 vDice; varying float vLit; varying float vShade; varying float vSeen;
      vec3 travel(float s){ float x = clamp((s + ${EARLY}.)/(uSpan.x + ${EARLY}.), 0., 1.)*${STEPS - 1}., i = min(floor(x), ${STEPS - 2}.); return mix(texelFetch(uRoute, ivec2(int(i), 0), 0).xyz, texelFetch(uRoute, ivec2(int(i) + 1, 0), 0).xyz, x - i); }
      float pushed(float u){ return u <= 0. ? 0. : u < uSpan.y ? u*u*.5/uSpan.y : u - uSpan.y*.5; }
      vec3 where(float s){ return travel(s) + aHome.xyz + swayed(aHome.xyz, s, uSpan.z) + uTurn.xyz*pushed(s - uTurn.w - aHome.w); }
      void main(){
        vec3 at = where(uS), from = at - uEye; float d = length(from);
        gl_Position = vec4(2., 2., 2., 1.);
        #ifdef CLOSE
          if (d >= uDetail || uMirror.x > .5) return;                                                         // 倒影里不画细的
        #else
          if (d < uDetail || (uMirror.x > .5 && aDice.w > .5)) return;                                              // 倒影碎在水里，少画一半看不出来
        #endif
        vec4 seen = projectionMatrix*viewMatrix*vec4(at, 1.); if (seen.w < -2. || max(abs(seen.x), abs(seen.y)) > seen.w + 3.*projectionMatrix[1][1]) return;   // 不在画面里的，后面的都不用算
        vec3 before = where(uS - .08), after = where(uS + .08), v = (after - before)/.16, pull = (after + before - 2.*at)/.0064;
        v += (aDice.xyz - .5)*vec3(1.6, 1.1, 1.6) + .9*sin(uS*1.7 + aDice.zxy*6.283);                       // 谁都不完全跟旁边一个方向
        at += .16*sin(uS*vec3(2.3, 2.9, 2.1) + aDice.xyz*6.283);
        at += from/max(d, .01)*1.1*exp(-d*d*.9);                                                             // 贴脸的往外让
        vec3 ahead = normalize(v), level = vec3(0., 9.8, 0.) + (pull - ahead*dot(pull, ahead))*1.1 + (aDice.w - .5)*4.*vec3(-ahead.z, 0., ahead.x);
        vec3 right = normalize(cross(ahead, level)), up = cross(right, ahead);
        // 扇几下，收住滑一小段。外面一截比里面慢半拍，往上抬的时候收一收
        float beat = uS*uBeat*(.85 + .3*aDice.x) + aDice.y*6.283, work = smoothstep(-.55, .25, sin(uS*1.9 + aDice.z*6.283));
        float inner = mix(.10, .24 + .74*sin(beat), work), outer = inner + mix(-.16, -.12 + .62*sin(beat - 1.15), work), lift = work*max(-cos(beat - .4), 0.);
        vec3 p = position, n = vec3(0., 1., 0.); float side = sign(aWing.x), r = abs(aWing.x);
        if (aWing.y > .5 && aWing.y < 1.5) {
          float a = min(r, .085), b = max(r - .085, 0.);
          p += vec3(side*(a*cos(inner) + b*cos(outer)*(1. - .28*lift)), a*sin(inner) + b*sin(outer), b*.55*lift);
          float turn = mix(inner, outer, smoothstep(.07, .10, r)); n = vec3(-side*sin(turn), cos(turn), 0.);
        } else n = normalize(vec3(position.x, position.y - .003, 0.) + 1e-5);
        float pixels = .38*uBig*projectionMatrix[1][1]*uTall*.5/max(d, .1), bold = mix(1., 2.1, smoothstep(12., 90., d)), grow = max(1., 2.2/(pixels*bold));   // 远处的画大一倍，一群才有分量，不然薄得像灰；还小过两个像素的再放大，按盖住多少化淡
        vSeen = 1./(grow*grow); grow *= bold;
        vec3 q = at + (right*p.x + up*p.y - ahead*p.z)*uBig*grow;
        vWorld = q; vN = right*n.x + up*n.y - ahead*n.z; vWing = vec3(r, aWing.yz); vBody = position; vDice = aDice;
        float age = uS - uTurn.w - aHome.w; vLit = aLit + (age > 0. ? smoothstep(0., .06, age)*exp(-age*2.)*exp(-aHome.w*.1) : 0.);
        vShade = mix(.22, 1., smoothstep(-.7, .5, dot(aHome.xyz/uSize, uSun)));                               // 朝着太阳的那一边亮，群里头和背面被别的鸟挡着
        gl_Position = projectionMatrix*viewMatrix*vec4(q, 1.);
      }`,
    fragmentShader: /* glsl */ `
      ${AIR_GLSL} ${DICE_GLSL}
      uniform vec3 uTone; uniform vec3 uShine; varying vec3 vWorld; varying vec3 vN; varying vec3 vWing; varying vec3 vBody; varying vec4 vDice; varying float vLit; varying float vShade; varying float vSeen;
      void main(){
        vec3 ray = normalize(vWorld - cameraPosition), n = normalize(vN), albedo = uTone; if (dot(n, ray) > 0.) n = -n;
        float gloss = .25, edge = 1., rim = 1. - abs(dot(n, ray)), thin = vWing.y > .5 && vWing.y < 2.5 ? 1. : 0.;
        #ifdef CLOSE
          edge = .15; ${paint}
        #endif
        float sun = max(dot(n, uSun), 0.), back = max(-dot(n, uSun), 0.)*thin;
        vec3 color = albedo*(uSunColor*sun*vShade + skyOn(n)) + uSunColor*vShade*(back*(albedo*2.2 + vec3(.05, .022, .008)) + gloss*pow(max(dot(reflect(ray, n), uSun), 0.), 26.)*.5);
        color += gloss*.09*skyColor(reflect(ray, n))*pow(1. - max(-dot(n, ray), 0.), 3.) + uShine*vLit*(.04 + .7*pow(rim, 3.)*(1. - .9*thin) + edge*(.25 + .75*thin*abs(dot(n, uSun))));
        color = throughAir(color, cameraPosition, vWorld);
        gl_FragColor = vec4(mix(skyColor(ray), color, vSeen), 1.);
      }`,
  });
  const MOST = 1400, spread = (base: THREE.BufferGeometry, count: number, live: boolean) => {
    const one = new three.InstancedBufferGeometry(); one.index = base.index; for (const name of Object.keys(base.attributes)) one.setAttribute(name, base.attributes[name]!);
    if (!base.attributes.aWing) one.setAttribute('aWing', new three.Float32BufferAttribute(new Float32Array(base.attributes.position!.count * 3), 3));
    for (const [name, wide] of [['aHome', 4], ['aDice', 4], ['aLit', 1]] as const) { const list = new three.InstancedBufferAttribute(new Float32Array(count * wide), wide); if (live) list.setUsage(three.DynamicDrawUsage); one.setAttribute(name, list); }
    one.instanceCount = live ? 0 : count;
    return one;
  };
  const [all, few] = [spread(far, homes.length, false), spread(near, MOST, true)], meshes = [new three.Mesh(all, material(false)), new three.Mesh(few, material(true))];
  const fill = (to: THREE.InstancedBufferGeometry, slot: number, i: number, lit: number) => { (to.attributes.aHome!.array as Float32Array).set([...homes[i]!, delay[i]!], slot * 4); (to.attributes.aDice!.array as Float32Array).set(dice[i]!, slot * 4); (to.attributes.aLit!.array as Float32Array)[slot] = lit; };
  homes.forEach((_, i) => fill(all, i, i, 0));
  // 每帧先一小块一小块地筛，离镜头老远的整块跳过，不一只一只算
  const block = flock.gap * 2.6, blocks = new Map<string, number[]>();
  homes.forEach((home, i) => { const key = home.map(x => Math.floor(x / block)).join(), list = blocks.get(key); if (list) list.push(i); else blocks.set(key, [i]); });
  const inside = (i: number) => Math.hypot(...homes[i]!.map(x => x / block - Math.floor(x / block) - 0.5));
  for (const list of blocks.values()) list.sort((a, b) => inside(a) - inside(b));   // 每块最中间的一只站在最前，拿它代表整块
  for (const mesh of meshes) mesh.frustumCulled = false;
  return {
    meshes,
    update(s: number, eye: V3, lit?: (i: number) => number, tall = 1080) {
      uniforms.uS.value = s; uniforms.uEye.value.set(...eye); uniforms.uTall.value = tall;
      let slot = 0;
      const away = (i: number) => { const [x, y, z] = flock.where(i, s); return Math.hypot(x - eye[0], y - eye[1], z - eye[2]); };
      for (const list of blocks.values()) if (away(list[0]!) < detail + 1 + block * 1.8) for (const i of list) if (slot < MOST && away(i) < detail + 0.5) fill(few, slot++, i, clamp01(lit?.(i) ?? 0));
      few.instanceCount = slot; meshes[1]!.visible = slot > 0;
      for (const name of ['aHome', 'aDice', 'aLit']) few.attributes[name]!.needsUpdate = true;
    },
    dispose() { route.dispose(); for (const one of [all, few, near, far]) one.dispose(); for (const mesh of meshes) (mesh.material as THREE.Material).dispose(); },
  };
}
