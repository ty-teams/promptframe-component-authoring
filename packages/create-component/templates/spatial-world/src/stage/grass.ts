/**
 * 一片草：近处一根根，远处成片，从同一处长过去，中间看不出接缝。夜里一盏灯最好看：光从草尖里透过来，越往外只剩尖上亮。
 *
 *   const grass = createGrass(stage, {center: [0, 0, 0], reach: 26, near: 3, height: .34});   // 按米写
 *   objects 里放 ...grass.meshes。风和灯自己跟着时间走，不用每帧更新
 *
 * 光用 lampsAt（灯不写 aim 就是四面都照）和 lightAt；灯周围两三米每根草都投影子，灯一晃影子跟着晃；再远按灯多高、草多深估。太阳底下要树影，把它传进 createShadow 的 cover。
 * 风写在 wind 里：gusts 是第几秒有一阵风吹到 center。windAt(t) 是这一刻有多大，挂着的灯、衣角、风声都照它走。
 * 地不平就传 ground，树桩、石头、路用 clear 空出来。地已经自己铺了就写 soil: null，只要草；不然两张地叠在同一个高度，会抢出一圈圈黑纹。
 * 白天的短草、一丛丛的疏草把 shade 写小：默认是照密草写的，草根里几乎是黑的，草一疏就成了一地墨点。
 */
import type * as THREE from 'three';
import {AIR_GLSL, DETAIL_GLSL} from './air';
import {LAMP_GLSL} from './lamps';
import {clamp01, hex, mix, seededRandom, type V3} from './maths';
import type {Stage} from './types';

export type Wind = {
  /** 往哪边吹，只看方向 */ way: [number, number];
  /** 一直有的那点微风，0 到 1 */ calm?: number;
  /** 一阵一阵：第几秒吹到 center，多大（1 是草弯下去一半） */ gusts?: {when: number; strong: number}[];
  /** 一阵风一秒跑多远，米 */ speed?: number;
};
const MOST = 6;
const between = (a: number, b: number, x: number) => { const u = clamp01((x - a) / (b - a)); return u * u * (3 - 2 * u); };

/** 草和树共用的风：field 是 gusts 写的那个中心。着色器里 blowAt(位置, 晚多少秒) 是这一刻那里的风有多大，一阵大的像一道浪推过去 */
export const windUniforms = (three: Stage['three'], noise: THREE.Texture, wind: Wind, field: THREE.Vector4): Record<string, {value: unknown}> => {
  const long = Math.hypot(...wind.way) || 1, gusts = (wind.gusts ?? []).slice(0, MOST);
  return {
    uNoise: {value: noise}, uField: {value: field},
    uWind: {value: new three.Vector4(wind.way[0] / long, wind.way[1] / long, wind.speed ?? 4.5, wind.calm ?? 0.25)},
    uGust: {value: Array.from({length: MOST}, (_, i) => new three.Vector2(gusts[i]?.when ?? -99, gusts[i]?.strong ?? 0))},
  };
};
export const WIND_GLSL = /* glsl */ `
  uniform vec4 uWind; uniform vec2 uGust[${MOST}];
  float blowAt(vec2 root, float late){
    vec2 out_ = root - uField.xy; float along = dot(out_, uWind.xy)/uWind.z;
    float patchy = textureLod(uNoise, root*.045 - uWind.xy*uTime*.05*uWind.z*.35, 0.).g, blow = uWind.w*(.15 + 1.3*patchy*patchy);   // 一直有的微风随处深浅不一
    for (int i = 0; i < ${MOST}; i++) { float s = uTime - uGust[i].x - along + (patchy - .5)*.6 - late; blow += uGust[i].y*smoothstep(-.45, .25, s)*exp(-max(s - .1, 0.)*1.25)*(.55 + .9*patchy); }
    return blow;
  }`;

/** 太阳照得到多少，在顶点上算：叶子比影子的边还小，一片叶子一个深浅就够。要 createShadow 的 cover 传进来才有 */
export const shadeUniforms = (three: Stage['three']): Record<string, {value: unknown}> => ({uShadowMap: {value: null}, uShadowMatrix: {value: new three.Matrix4()}, uShadowOn: {value: new three.Vector3()}});
export const SHADE_GLSL = /* glsl */ `
  uniform sampler2D uShadowMap; uniform mat4 uShadowMatrix; uniform vec3 uShadowOn;
  float sunAt(vec3 p, float lift){
    if (uShadowOn.x < .5) return 1.;
    vec3 q = (uShadowMatrix*vec4(p + uSun*lift, 1.)).xyz;
    if (any(lessThan(q, vec3(.002))) || any(greaterThan(q, vec3(.998)))) return 1.;
    float sum = 0.;
    for (int i = 0; i < 4; i++) sum += step(q.z - .0004, textureLod(uShadowMap, q.xy + vec2(float(i & 1) - .5, float(i >> 1) - .5)*.0016, 0.).x);
    return sum*.25;
  }`;

/** 灯光穿过草丛还剩多少：路上有多长一段走在草尖以下 */
const LIGHT = (lamps: boolean) => /* glsl */ `
  uniform sampler2D uNoise; uniform vec4 uField;   // 中心 x、z，草多高，草多密
  vec3 lampIn(vec3 p, float high, out vec3 toward, out float seen){
    vec3 sum = vec3(0.); toward = vec3(0., 1., 0.); seen = 1.;${lamps ? /* glsl */ `
    float most = 0.;
    for (int i = 0; i < 4; i++) {
      vec4 power = uStudioColor[i]; if (power.r + power.g + power.b <= 0.) continue;
      vec3 way = uStudioAt[i].xyz - p; float far = max(length(way), 1e-3), r = uStudioAt[i].w; way /= far;
      float cone = smoothstep(uStudioAim[i].w, max(power.w, uStudioAim[i].w + 1e-4), dot(-way, uStudioAim[i].xyz));
      if (cone <= 0.) continue;
      float flatly = far*length(way.xz), rise = max(way.y*far, 1e-3), deep = clamp((uField.z*.85 - high)/rise, 0., 1.)*flatly;
      float turn = atan(way.z, way.x), comb = textureLod(uNoise, vec2(turn*1.9, far*.035), 0.).g*.55 + textureLod(uNoise, vec2(turn*6.1, far*.09 + .4), 0.).b*.45;
      vec3 one = power.rgb*cone/(far*far + r*r + .012); float left = exp(-deep*uField.w*(.15 + 3.4*comb*comb));
      float much = one.r + one.g + one.b; if (much > most) { most = much; toward = way; seen = left; one /= max(left, 1e-3); }
      sum += one*left;
    }` : ''}
    return sum;
  }${lamps ? /* glsl */ `
  /** 第一盏灯的影子图：一根根草的影子。出了图就用上面估出来的 seen 接着 */
  float lampShade(vec3 p, float seen, float lift){
    if (uStudioLens[0].x <= 0.) return seen;
    vec4 q = uStudioMatrix[0]*vec4(p, 1.); if (q.w <= 0.) return seen;
    vec3 c = q.xyz/q.w; float rim = smoothstep(.5, .44, max(abs(c.x - .5), abs(c.y - .5))); if (rim <= 0.) return seen;
    float turn = fract(52.9829189*fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))))*6.2832, sum = 0.;
    for (int i = 0; i < 4; i++) sum += step(q.w - lift, studioDepth(uStudioShadow0, c.xy + studioSpread(float(i), 4., turn)*.0016, uStudioLens[0]));
    return mix(seen, sum*.25, rim);
  }` : ''}`;

export function createGrass(stage: Stage, {center = [0, 0, 0], reach = 26, near = 3, height = 0.34, blades = 34000, thick = 1, shade = 1, color = hex('#5f7434'), dry = hex('#a08a4e'), much = 0.4, soil: under = [0.045, 0.032, 0.02], frost = 0.4, wind = {way: [1, 0.2]}, ground = () => 0, clear = []}: {
  /** 看得最清楚的那一处，最密，往外越来越疏、一丛一丛越来越大 */ center?: V3;
  /** 长到多远 */ reach?: number; /** 多近的草一根根长 */ near?: number;
  /** 草多高，米。割过的草坪 .06，野地 .35 */ height?: number;
  /** 近处多少根 */ blades?: number; /** 挡光多厉害 */ thick?: number; /** 草根底下多暗：1 是密草，根上几乎是黑的；白天的草坡 .3 到 .5，沙地上稀稀拉拉几丛 .15 */ shade?: number;
  /** 青的、枯的各什么颜色，枯的占几成 */ color?: V3; dry?: V3; much?: number; /** 草缝里露出来的地，白天要浅些。地自己另外铺了就写 null */ soil?: V3 | null; /** 尖上的霜或露，0 到 1 */ frost?: number;
  wind?: Wind; ground?: (x: number, z: number) => number;
  /** 不长草的地方 */ clear?: {at: V3; radius: number}[];
} = {}) {
  const {three, air, noise} = stage;
  const random = seededRandom(stage.seed + 71);
  const uniforms: Record<string, {value: unknown}> = {
    ...air.uniforms, ...windUniforms(three, noise, wind, new three.Vector4(center[0], center[2], height, 5.2 * thick)), ...shadeUniforms(three), uTall: {value: 720},
    uGreen: {value: new three.Vector3(...color)}, uDry: {value: new three.Vector3(...dry)}, uMuch: {value: much}, uFrost: {value: frost}, uDeep: {value: shade}, uSoil: {value: new three.Vector3(...(under ?? [0, 0, 0]))},
  };
  const lit = LIGHT(Boolean(air.lamps));

  /** 一片叶子：左右两行点，往上收尖。leaves 片一丛，丛里各朝各的 */
  const leaf = (rows: number, leaves: number, spread: number) => {
    const at: number[] = [], own: number[] = [], faces: number[] = [];
    for (let k = 0; k < leaves; k += 1) {
      const turn = leaves > 1 ? (k / leaves + 0.1 * random()) * Math.PI * 2 : 0, far = leaves > 1 ? spread * Math.sqrt(random()) : 0, tall = leaves > 1 ? 0.55 + 0.45 * random() : 1, from = at.length / 3;
      for (let i = 0; i <= rows; i += 1) for (const side of i === rows ? [0] : [-1, 1]) { at.push(side, i / rows, 0); own.push(Math.cos(turn) * far, Math.sin(turn) * far, turn, tall); }
      for (let i = 0; i < rows; i += 1) { const a = from + i * 2; if (i === rows - 1) faces.push(a, a + 1, a + 2); else faces.push(a, a + 1, a + 3, a, a + 3, a + 2); }
    }
    const geometry = new three.BufferGeometry();
    geometry.setAttribute('position', new three.Float32BufferAttribute(at, 3));
    geometry.setAttribute('aOwn', new three.Float32BufferAttribute(own, 4));
    geometry.setIndex(faces);
    return geometry;
  };

  const vertexShader = /* glsl */ `
      ${AIR_GLSL}
      ${`${air.lamps ? LAMP_GLSL : ''}${lit}`.replace(/gl_FragCoord/g, 'vec4(0.)')}
      attribute vec4 aRoot; attribute vec4 aTrait; attribute vec4 aOwn;   // 根在哪、多高；朝向、弯多少、多宽、枯不枯
      ${WIND_GLSL}
      ${SHADE_GLSL}
      uniform float uTall;
      varying vec3 vWorld; varying vec3 vOut; varying vec3 vSide; varying vec3 vLeaf; varying vec3 vLit; varying vec3 vToward; varying float vSeen; varying float vSun;
      void main(){
        float fine = 1.;
        vec2 root = aRoot.xz + mat2(cos(aTrait.x), sin(aTrait.x), -sin(aTrait.x), cos(aTrait.x))*aOwn.xy;
        float turn = aTrait.x + aOwn.z, v = position.y, tall = aRoot.w*aOwn.w, own = aTrait.y;
        float blow = blowAt(root, .22*fract(aTrait.w*9.1));
        float beat = own*37. + root.x*3.1;
        blow *= (.62 + .76*fract(aTrait.w*5.7 + own*3.))*(1. + .3*sin(uTime*(1.7 + 1.9*aTrait.w) + beat));   // 有的软有的硬，各抖各的，才不像一齐摆
        vec2 dir = vec2(cos(turn), sin(turn)), over = dir*own*(1. + .5*aOwn.w) + uWind.xy*blow + vec2(-uWind.y, uWind.x)*blow*.3*sin(uTime*(1.3 + aTrait.w) + beat*1.7);
        float bend = max(length(over), 1e-3); over /= bend; bend = min(bend, 2.1);
        // 顺着一段圆弧弯过去，弯了也不变长
        float a = bend*v; vec3 lean = vec3(over.x, 0., over.y);
        vec3 p = vec3(root.x, aRoot.y, root.y) + tall/bend*((1. - cos(a))*lean + sin(a)*vec3(0., 1., 0.));
        vec3 up = cos(a)*vec3(0., 1., 0.) + sin(a)*lean, side = normalize(vec3(-dir.y, 0., dir.x) - up*dot(vec3(-dir.y, 0., dir.x), up) + vec3(1e-4, 0., 2e-4));
        float far = max(-(viewMatrix*vec4(p, 1.)).z, .01), pixel = far*2./(projectionMatrix[1][1]*uTall);
        float wide = aTrait.z*(1. - v*v*.94), least = pixel*.55;
        vec3 n = normalize(cross(up, side));
        float drawn = max(wide, least*(1. - v*.25)); fine = mix(.45, 1., min(wide/drawn, 1.)); p += side*position.x*drawn;   // 细过一个像素就画宽一点、暗一点，不会断成一截截
        #ifndef FOR_SHADOW
        p = mix(vec3(root.x, aRoot.y, root.y), p, smoothstep(.12, .3, distance(cameraPosition.xz, root) + max(cameraPosition.y - aRoot.y - tall, 0.)));   // 贴到镜头上的收下去
        vSun = sunAt(p, .03);
        vWorld = p; vOut = n; vSide = side; vLeaf = vec3(position.x, v, aTrait.w);
        vLit = lampIn(p, p.y - aRoot.y, vToward, vSeen)*fine;
        #endif
        gl_Position = projectionMatrix*viewMatrix*vec4(p, 1.);
      }`;
  /** 近处的草画进灯的影子图 */
  const depth = new three.ShaderMaterial({uniforms, side: three.DoubleSide, defines: {FOR_SHADOW: ''}, vertexShader, fragmentShader: 'void main(){ gl_FragColor = vec4(1.); }'});
  const material = new three.ShaderMaterial({
    uniforms, side: three.DoubleSide, vertexShader,
    fragmentShader: /* glsl */ `
      ${AIR_GLSL}
      ${air.lamps ? LAMP_GLSL : ''}
      ${lit}
      uniform vec3 uGreen; uniform vec3 uDry; uniform float uMuch; uniform float uFrost; uniform float uDeep;
      varying vec3 vWorld; varying vec3 vOut; varying vec3 vSide; varying vec3 vLeaf; varying vec3 vLit; varying vec3 vToward; varying float vSeen; varying float vSun;
      /** 光从哪边来：照在看得见的这一面，还是从背后透过来 */
      vec3 onLeaf(vec3 n, vec3 view, vec3 l, vec3 skin, vec3 through, float gloss){
        float a = dot(n, l), b = dot(n, view), same = a*b;
        float thin = pow(max(dot(-view, l), 0.), 3.);
        vec3 h = normalize(l + view);
        return skin*max(same > 0. ? abs(a) : 0., .04) + through*((same < 0. ? abs(a) : 0.)*.42 + .05 + 1.5*thin) + vec3(gloss*pow(abs(dot(n, h)), 34.));
      }
      void main(){
        float v = clamp(vLeaf.y, 0., 1.);
        vec3 n = normalize(vOut + vSide*vLeaf.x*.55), view = normalize(cameraPosition - vWorld);
        float old = smoothstep(1. - uMuch - .15, 1. - uMuch + .15, vLeaf.z + (v - .5)*.5);          // 从尖上开始枯
        vec3 skin = mix(uGreen, uDry, old);
        skin *= mix(.85, .16 + 1.04*v*sqrt(v), uDeep)*(.7 + .6*fract(vLeaf.z*7.3)); skin *= 1. - .3*exp(-vLeaf.x*vLeaf.x*30.);   // 中间一道筋
        float cold = smoothstep(.45, 1., v + .4*(fract(vLeaf.z*3.7) - .5))*uFrost; skin = mix(skin, vec3(.62, .63, .64), cold*.5);           // 尖上带一点霜，灯一照一根根跳出来
        vec3 through = skin*mix(vec3(1.15, 1.05, .45), vec3(1.2, .95, .6), old)*(.35 + .9*v);
        vec3 lamp = vLit*${air.lamps ? 'lampShade(vWorld, vSeen, .014)' : '1.'};
        float shut = mix(1., v*v*.85 + .15, uDeep);                                                    // 越往根越暗
        vec3 color = lamp*onLeaf(n, view, normalize(vToward), skin, through, .06 + .16*cold)
          + uSunColor*vSun*shut*shut*onLeaf(n, view, uSun, skin, through, .05)
          + skin*skyOn(vec3(n.x*.3, .8, n.z*.3))*shut;
        gl_FragColor = vec4(throughAir(min(color, vec3(3.)), cameraPosition, vWorld), 1.);
      }`,
  });

  // ---- 种下去。越靠近 center 越密；分成一格格，看不见的那几格不画，看得见的从近到远画，被挡住的就不用算
  const CELLS = 7, meshes: THREE.Mesh[] = [], geometries: THREE.BufferGeometry[] = [];
  const free = (x: number, z: number) => clear.every(({at, radius}) => Math.hypot(x - at[0], z - at[2]) > radius * (0.85 + 0.3 * random()));
  const plant = (count: number, from: number, to: number, even: number, base: THREE.BufferGeometry, shape: (far: number, clump: number) => {tall: number; wide: number; bend: number}) => {
    const beds = Array.from({length: CELLS * CELLS}, () => ({root: [] as number[], trait: [] as number[]}));
    // 多半长成一丛一丛：同一丛差不多高，往外撇
    let clump = {x: 0, z: 0, r: 0, left: 0, tone: 0, lift: 1};
    for (let i = 0; i < count; i += 1) {
      const spot = () => { const r = Math.sqrt(mix(from ** (2 / even), to ** (2 / even), random())) ** even, a = random() * Math.PI * 2; return [center[0] + r * Math.cos(a), center[2] + r * Math.sin(a), r] as const; };
      const single = random() < 0.42;
      if (!single && clump.left <= 0) { const [x, z, r] = spot(); clump = {x, z, r: (0.05 + 0.13 * random()) * Math.max(1, r / near), left: 14 + 46 * random(), tone: random(), lift: 0.65 + 0.95 * random() ** 1.6}; }
      let [x, z] = spot(), away = random() * Math.PI * 2, tone = random(), lift = 0.45 + 0.75 * random();
      if (!single) {
        clump.left -= 1;
        const r = clump.r * Math.sqrt(random());
        x = clump.x + r * Math.cos(away); z = clump.z + r * Math.sin(away);
        away += (random() - 0.5) * 1.4; tone = clamp01(clump.tone * 0.7 + random() * 0.3); lift = clump.lift * (0.6 + 0.4 * random());
      } else away = random() * Math.PI * 2;
      if (!free(x, z)) continue;
      const far = Math.hypot(x - center[0], z - center[2]), {tall, wide, bend} = shape(far, lift);
      const cell = (v: number) => Math.min(CELLS - 1, Math.max(0, Math.floor((v / to / 2 + 0.5) * CELLS))), bed = beds[cell(x - center[0]) * CELLS + cell(z - center[2])]!;
      bed.root.push(x, ground(x, z) - 0.01, z, tall);
      bed.trait.push(away, bend, wide, tone);
    }
    for (const {root, trait} of beds) {
      if (!root.length) continue;
      const geometry = new three.InstancedBufferGeometry();
      geometry.index = base.index;
      for (const name of ['position', 'aOwn']) geometry.setAttribute(name, base.getAttribute(name));
      geometry.setAttribute('aRoot', new three.InstancedBufferAttribute(new Float32Array(root), 4));
      geometry.setAttribute('aTrait', new three.InstancedBufferAttribute(new Float32Array(trait), 4));
      geometry.instanceCount = root.length / 4;
      const box = new three.Box3();
      for (let i = 0; i < root.length; i += 4) box.expandByPoint(new three.Vector3(root[i], root[i + 1], root[i + 2]));
      const mesh = new three.Mesh(geometry, material);
      box.getCenter(mesh.position);   // 草的位置都是世界坐标，这里只给排先后用
      geometry.boundingSphere = new three.Sphere(new three.Vector3(), box.getSize(new three.Vector3()).length() / 2 + height * 2.5);
      mesh.renderOrder = 0.5;
      if (from === 0) mesh.userData.depth = depth;
      mesh.onBeforeRender = renderer => { uniforms.uTall!.value = renderer.getRenderTarget()?.height ?? 720; };
      geometries.push(geometry);
      meshes.push(mesh);
    }
    geometries.push(base);
  };
  const bent = () => 0.22 + 1.05 * random() ** 1.5;
  plant(blades, 0, near * 1.25, 1.35, leaf(6, 1, 0), (_, lift) => ({tall: height * lift, wide: 0.0017 + 0.0019 * random(), bend: bent()}));
  plant(Math.round(blades * 0.34), near * 0.85, near * 3.2, 1.2, leaf(3, 5, 0.05), (far, lift) => ({tall: height * lift, wide: 0.0026 + 0.0008 * (far / near), bend: bent()}));
  plant(Math.round(blades * 0.4), near * 2.8, reach, 1.25, leaf(2, 6, 0.16), (far, lift) => ({tall: height * lift * 1.05, wide: 0.004 + 0.0011 * (far / near), bend: bent()}));

  // ---- 草根下面的地：土、碎草，远处草长不到的地方也靠它接着
  const rings = 90, spokes = 96, spots: number[] = [], faces: number[] = [];
  for (let i = 0; i <= rings; i += 1) for (let k = 0; k < spokes; k += 1) {
    const r = (reach * 5) * (i / rings) ** 3, a = (k / spokes) * Math.PI * 2, [x, z] = [center[0] + r * Math.cos(a), center[2] + r * Math.sin(a)];
    spots.push(x, ground(x, z), z);
    if (i) { const [p, q] = [i * spokes + k, i * spokes + ((k + 1) % spokes)]; faces.push(p - spokes, q, p, p - spokes, q - spokes, q); }
  }
  const earth = new three.BufferGeometry();
  earth.setAttribute('position', new three.Float32BufferAttribute(spots, 3));
  earth.setIndex(faces);
  earth.computeVertexNormals();
  const soil = new three.ShaderMaterial({
    uniforms, side: three.DoubleSide,
    vertexShader: 'varying vec3 vWorld; varying vec3 vUp; void main(){ vWorld = position; vUp = normal; gl_Position = projectionMatrix*viewMatrix*vec4(position, 1.); }',
    fragmentShader: /* glsl */ `
      ${AIR_GLSL}
      ${DETAIL_GLSL}
      ${air.lamps ? LAMP_GLSL : ''}
      ${lit}
      ${SHADE_GLSL}
      uniform vec3 uGreen; uniform vec3 uDry; uniform vec3 uSoil; uniform float uDeep; varying vec3 vWorld; varying vec3 vUp;
      void main(){
        vec2 p = vWorld.xz; vec4 big = texture2D(uNoise, p*.11), mid = texture2D(uNoise, p*1.3), fine = texture2D(uNoise, p*vec2(9., 5.));
        vec3 skin = mix(uSoil, mix(uGreen, uDry, big.g)*mix(.8, .35, uDeep), smoothstep(.35, .7, mid.g*.6 + fine.b*.4))*(.5 + fine.b), toward; float seen;
        float gone = smoothstep(${(reach * 0.55).toFixed(2)}, ${reach.toFixed(2)}, distance(p, uField.xy));            // 草长到头了，地自己接上草的颜色
        skin = mix(skin, mix(uGreen, uDry, big.g)*(.35 + .6*mid.g), gone);
        vec3 n = normalize(vUp + vec3(mid.g - .5, 0., fine.g - .5)*.8), light = lampIn(vWorld, 0., toward, seen)*${air.lamps ? 'lampShade(vWorld, seen, .012)' : '1.'};
        vec3 color = skin*(light*(max(dot(n, toward), 0.) + .15) + mix(mix(.8, .12, uDeep), .8, gone)*(uSunColor*sunAt(vWorld, .03)*max(dot(n, uSun), 0.)*1.5 + skyOn(n)));
        gl_FragColor = vec4(throughAir(color, cameraPosition, vWorld), 1.);
      }`,
  });
  const floor = new three.Mesh(earth, soil);
  floor.frustumCulled = false;
  floor.renderOrder = 1;
  if (under) meshes.push(floor);

  return {
    meshes, uniforms,
    /** 时间从 air 走，风也是，所以不用每帧更新 */
    dispose() { for (const one of geometries) one.dispose(); earth.dispose(); material.dispose(); depth.dispose(); soil.dispose(); },
  };
}

/** 这一刻 center 那里的风有多大。挂着的灯、衣角、旗子和风声都照它走 */
export const windAt = ({calm = 0.25, gusts = []}: Wind, t: number) => gusts.reduce((sum, {when, strong}) => sum + strong * between(-0.45, 0.25, t - when) * Math.exp(-Math.max(t - when - 0.1, 0) * 1.25), calm * 0.6);
