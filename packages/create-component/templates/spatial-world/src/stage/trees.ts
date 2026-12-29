/**
 * 树：一棵可以走到跟前看叶子，一片林子可以看到天边。冬天是光枝，叶子能当着镜头长出来；和草吹的是同一阵风。
 *
 *   const trees = createTrees(stage, {trees: [{at: [2, -3], tall: 8}], count: 160, reach: 90, height: 7, wind, leaf: {when: 3, takes: 2.5}});   // 按米写
 *   const shadow = createShadow(stage, trees.casters, {center: [0, 2, 0], reach: 40}); shadow.cover(trees, grass);   // 叶子漏下来的光斑落在草上
 *   objects 里放 shadow.mesh、...trees.meshes；update 里 shadow.refresh()
 *
 * trees 是点名种的，摆在构图要它的地方；count 是再随手撒多少棵，clear 空出路和人站的地方。离 center 不到 near 的叶子一片片画，再远越来越省。
 * leaf 写数：0 是光枝，1 是长满。写 {when, takes}：第几秒开始从 center 长，每棵多少秒长满，跟着风头一棵棵长过去。自己另有主意就每帧改 uniforms.uLeaf.value.x。
 * wind 和 createGrass 传同一个，叶子翻白、草弯腰就是同一阵风。逆光最好看：叶子是透的。
 * 慢不慢：samples/thaw 里 420 棵连影子，1280×720、GTX 1080 Ti 上每帧约多 2.8 毫秒，减到 210 棵约多 2 毫秒。减半省不到一半，跟前那几棵减不掉。
 */
import type * as THREE from 'three';
import {AIR_GLSL} from './air';
import {SHADE_GLSL, shadeUniforms, WIND_GLSL, windUniforms, type Wind} from './grass';
import {LAMP_GLSL} from './lamps';
import {add, clamp01, hex, mix, scale, seededRandom, type V3} from './maths';
import type {Stage} from './types';

const unit = (a: V3): V3 => scale(a, 1 / (Math.hypot(...a) || 1));
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** 一根枝：一串点和粗细。soft 是风里有多软，beat 是摇的拍子。两样都沿着枝条慢慢变，分杈的地方和母枝一样，风再大也不会断开 */
type Branch = {points: V3[]; radii: number[]; level: number; soft: number[]; beat: number[]; rank: number};

/** 长一棵树，树高是 1。每一级枝条自己拐几小段、往上翘一点，再分出细一号的几根 */
function sprout(random: () => number, spread: number) {
  const branches: Branch[] = [], TWIGS = 4;
  const off = (dir: V3, angle: number, turn: number): V3 => {
    const side = unit(cross(dir, Math.abs(dir[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0])), up = cross(side, dir);
    return unit(add(scale(dir, Math.cos(angle)), add(scale(side, Math.sin(angle) * Math.cos(turn)), scale(up, Math.sin(angle) * Math.sin(turn)))));
  };
  const grow = (from: V3, dir: V3, long: number, thick: number, level: number, soft: number, beat: number, drift: number) => {
    const steps = [9, 6, 6, 5, 5][level]!, points = [from], radii = [thick], softs = [soft], beats = [beat], rough = [0.07, 0.2, 0.24, 0.26, 0.24][level]!, lift = [0.02, 0.1, 0.09, 0.05, 0.0][level]!;
    let at = from, way = dir;
    for (let i = 1; i <= steps; i += 1) {
      way = unit([way[0] + (random() - 0.5) * 2 * rough, way[1] + (random() - 0.5) * 1.4 * rough + lift + (level ? 0.3 * (1 - spread) : 0), way[2] + (random() - 0.5) * 2 * rough]);
      at = add(at, scale(way, long / steps));
      const u = i / steps;
      points.push(at); radii.push(thick * mix(1, level === TWIGS ? 0.35 : 0.42, u)); softs.push(soft + (level ? long * u * 1.6 : 0)); beats.push(beat + drift * u);
    }
    branches.push({points, radii, level, soft: softs, beat: beats, rank: random()});
    if (level === TWIGS) return;
    // 顺着枝条分杈，一根根绕着转开；到头的地方总有一根接着往前长
    const many = [8, 5, 4, 4][level]!, start = [mix(0.14, 0.36, spread), 0.3, 0.25, 0.2][level]!, turn = random() * 6.28;
    for (let k = 0; k < many; k += 1) {
      const last = k === many - 1, u = last ? 1 : mix(start, 0.95, (k + 0.7 * random()) / (many - 1)), i = Math.min(steps - 1, Math.floor(u * steps)), f = u * steps - i;
      const spot = points[i]!.map((v, j) => mix(v, points[i + 1]![j]!, f)) as V3, here = mix(radii[i]!, radii[i + 1]!, f);
      const ahead = unit(add(points[i + 1]!, scale(points[i]!, -1)));
      const angle = last ? 0.25 * random() : [mix(0.95, 0.72, u) * (0.35 + 0.65 * spread), 0.85, 0.85, 0.8][level]! * (0.8 + 0.4 * random());
      const next = [mix(0.4, 0.24, (u - start) / (1 - start)) * mix(0.55, 1, spread), 0.6, 0.6, 0.62][level]! * (level ? long : 1) * (0.8 + 0.4 * random()) * (last && level ? 0.8 : 1);
      const way = off(ahead, angle, turn + k * 2.4 + 0.5 * random()), dice = level < 2 ? random() : ((turn + k * 2.4) / 6.28) % 1;
      grow(spot, way, next, here * (last ? 0.95 : [0.55, 0.62, 0.66, 0.7][level]!), level + 1, mix(softs[i]!, softs[i + 1]!, f), level ? mix(beats[i]!, beats[i + 1]!, f) : 0.3 + 0.4 * dice, level ? (dice - 0.5) * 0.35 * next : 0);   // 枝短就少变一点，不然一小段里拍子差太多，枝条会被扯长
    }
  };
  grow([0, -0.02, 0], unit([(random() - 0.5) * 0.12, 1, (random() - 0.5) * 0.12]), 0.72, 0.021, 0, 0, random(), 0);
  // 树根从地里鼓出来，脚下粗一圈
  const trunk = branches[0]!;
  trunk.radii[0]! *= 1.5;
  for (let k = 0; k < 6; k += 1) {
    const a = (k + 0.6 * random()) * 1.05, far = 0.045 + 0.035 * random(), side: V3 = [Math.cos(a), 0, Math.sin(a)];
    branches.push({points: [[side[0] * 0.008, 0.055, side[2] * 0.008], [side[0] * 0.024, 0.018, side[2] * 0.024], [side[0] * far, -0.012, side[2] * far]], radii: [0.012, 0.0125, 0.006], level: 1, soft: [0, 0, 0], beat: [0, 0, 0], rank: 0});
  }
  const top = Math.max(...branches.flatMap(one => one.points.map(p => p[1])));   // 长完再量，按树高收成 1
  for (const one of branches) { one.points = one.points.map(p => scale(p, 1 / top)); one.radii = one.radii.map(r => r / top); one.soft = one.soft.map(v => v / top); }
  return branches;
}

export type Trees = ReturnType<typeof createTrees>;
export function createTrees(stage: Stage, {trees = [], count = 0, center = [0, 0, 0], reach = 80, near = 11, clear = [], height = 7, spread = 1, leaf = 1, size = 0.085, color = hex('#5c7a2c'), young = hex('#a3b04a'), bark = hex('#6b6055'), wind = {way: [1, 0.2]}, ground = () => 0, kinds = 3}: {
  /** 点名种的：在哪（x、z），多高，转多少 */ trees?: {at: [number, number]; tall?: number; turn?: number}[];
  /** 再撒多少棵 */ count?: number; /** 看得最清楚的那一处，风的时刻也从它算 */ center?: V3; /** 撒到多远 */ reach?: number; /** 多近的树叶子一片片画 */ near?: number;
  /** 不长树的地方 */ clear?: {at: V3; radius: number}[];
  /** 树多高，米 */ height?: number; /** 树冠多开：1 是橡树、榆树，.3 瘦高 */ spread?: number;
  /** 叶子长了几成，或者第几秒开始长、每棵长几秒 */ leaf?: number | {when: number; takes: number}; /** 一片叶子多长，米 */ size?: number;
  /** 长成的叶子、刚冒出来的嫩叶、树皮 */ color?: V3; young?: V3; bark?: V3;
  wind?: Wind; ground?: (x: number, z: number) => number; /** 几种长相轮着用 */ kinds?: number;
} = {}) {
  const {three, air, noise, slope} = stage, random = seededRandom(stage.seed + 137), shapes = Array.from({length: kinds}, (_, i) => sprout(seededRandom(stage.seed + 911 * (i + 1)), spread));   // 长相只跟种子走，多种一棵少种一棵都不变
  const uniforms: Record<string, {value: unknown}> = {
    ...air.uniforms, ...windUniforms(three, noise, wind, new three.Vector4(center[0], center[2], 0, 0)), ...shadeUniforms(three), uSlope: {value: slope}, uTall: {value: 720},
    uLeaf: {value: typeof leaf === 'number' ? new three.Vector3(leaf, 0, 0) : new three.Vector3(0, leaf.when, leaf.takes)},
    uGreen: {value: new three.Vector3(...color)}, uYoung: {value: new three.Vector3(...young)}, uBark: {value: new three.Vector3(...bark)},
  };

  /** 枝和叶共用：这一点在树上哪里，风把它推到哪里 */
  const SWAY = /* glsl */ `
      ${AIR_GLSL}
      uniform sampler2D uNoise; uniform vec4 uField; uniform float uTall;
      ${WIND_GLSL}
      attribute vec4 aRoot; attribute vec4 aTree;   // 根在哪、多高；转多少、深浅、早晚、叶子多长
      vec3 turned(vec3 p){ float c = cos(aTree.x), s = sin(aTree.x); return vec3(c*p.x + s*p.z, p.y, c*p.z - s*p.x); }
      vec3 swayed(vec3 p, float soft, float beat, out float blow){
        vec3 q = turned(p)*aRoot.w; vec2 at = aRoot.xz + q.xz;
        blow = blowAt(at, .1);
        float h = p.y*p.y*(3. - 2.*min(p.y, 1.)), t = uTime, own = aTree.y*40.;
        vec3 way = vec3(uWind.x, 0., uWind.y), side = vec3(-uWind.y, 0., uWind.x);
        // 整棵慢慢倒过去再回来，枝条各晃各的，越细越厉害
        float lean = blow*(.75 + .25*sin(t*1.9 + own)) + .1*uWind.w*sin(t*1.1 + own);
        q += aRoot.w*(way*lean*h*.045 + soft*(way*blow*.1 + (side*sin(t*(2.1 + beat) + beat*31. + own) + vec3(0., .8, 0.)*sin(t*(2.7 + beat) + beat*47. + own))*(.01 + .034*blow)));
        q.y -= aRoot.w*soft*blow*.05;
        return aRoot.xyz + q;
      }`;
  const woodShader = /* glsl */ `
      ${SWAY}
      attribute vec3 aOut; attribute vec4 aWood;   // 往外的方向；多粗、多软、拍子、细枝先舍掉谁
      varying vec3 vWorld; varying vec3 vN; varying vec3 vRound; varying vec3 vBark; varying float vThin;
      void main(){
        float blow; vec3 p = swayed(position, aWood.y, aWood.z, blow), n = turned(aOut);
        float far = max(-(viewMatrix*vec4(p, 1.)).z, .01), pixel = far*2./(projectionMatrix[1][1]*uTall), r = aWood.x*aRoot.w, drawn = max(r, pixel*.42);
        // 细过一个像素的画成一个像素宽，按比例少画几根，远看才是一层淡淡的枝，不闪
        #ifdef FOR_SHADOW
        drawn = r;
        #else
        drawn *= smoothstep(0., .25, r/drawn*1.15 - aWood.w);
        #endif
        vThin = r; vBark = vec3(position.y*aRoot.w, aTree.y, r); vRound = aOut; vN = n; vWorld = p + n*drawn;
        gl_Position = projectionMatrix*viewMatrix*vec4(vWorld, 1.);
      }`;
  const leafShader = /* glsl */ `
      ${SWAY}
      #ifndef FOR_SHADOW
      ${SHADE_GLSL}
      #endif
      uniform vec3 uLeaf;
      attribute vec4 aLeaf; attribute vec4 aFace; attribute vec4 aPoint;   // 叶片上哪一点、两个随机数；树冠往外的方向、多靠外；叶尖朝哪、多软
      varying vec3 vWorld; varying vec3 vN; varying vec3 vCrown; varying vec4 vLeaf; varying vec3 vTone; varying float vNew;
      void main(){
        float dice = aLeaf.z*.5 + .5, beat = aLeaf.w*.5 + .5, other = fract(dice*57.3 + beat*13.1), blow;
        vec3 p = swayed(position, aPoint.w*.5 + .5, beat, blow);
        // 长到哪一步：跟着风头，靠外的枝先冒，同一根枝上也有早有晚
        float along = dot(aRoot.xz + turned(position).xz*aRoot.w - uField.xy, uWind.xy)/uWind.z, all = uLeaf.z > 0. ? (uTime - uLeaf.y - along - aTree.z*.7)/uLeaf.z : uLeaf.x;
        float mine = clamp(all*1.7 - .7*(dice*.7 + .3*(1. - aFace.w)), 0., 1.), out_ = smoothstep(0., .8, mine), open = smoothstep(.25, 1., mine);
        open += .16*sin(open*3.1416)*open;
        float long_ = aTree.w*(.65 + .7*other)*mix(BUD*(.7 + .9*other), 1., out_);
        vec3 crown = turned(aFace.xyz), d = turned(aPoint.xyz);
        d = normalize(d + vec3(0., -.55*open, 0.) + vec3(uWind.x, .12, uWind.y)*min(blow, 1.4)*.75);
        vec3 s = normalize(cross(d, normalize(crown + vec3(.1, 1.2, .07) + (vec3(dice, other, beat) - .5)*1.3))), n = cross(s, d);
        // 抖：叶柄细，一阵风来就来回翻，露出发白的背面
        float shake = (.12 + 1.25*min(blow, 1.3))*sin(uTime*(5. + 5.*other) + dice*60.) + .8*blow*sin(uTime*(2.3 + dice) + other*30.), c = cos(shake), z = sin(shake);
        vec3 s2 = s*c + n*z, n2 = n*c - s*z;
        float x = aLeaf.x, y = max(aLeaf.y, 0.), fold = mix(1.45, .32, clamp(open, 0., 1.));
        p += long_*(d*y*1.04 + s2*x*mix(.5, cos(fold)*.62, out_) + n2*(abs(x)*sin(fold)*.62 - .2*y*y*open));
        vWorld = p; vN = normalize(n2 - s2*sign(x)*sin(fold)*abs(x) + d*.35*y*open); vCrown = crown; vLeaf = vec4(x, y, aFace.w, open); vNew = out_; vTone = vec3(dice, other, 1.);
        #ifndef FOR_SHADOW
        vTone.z = sunAt(p, .12);
        #endif
        gl_Position = projectionMatrix*viewMatrix*vec4(p, 1.);
        if (all <= 0. && BUD < .01) gl_Position = vec4(2., 2., 2., 1.);   // 还没长，不画
      }`;
  /** 灯照到的：不算影子，只看远近和朝向 */
  const LAMPS = air.lamps ? /* glsl */ `
      ${LAMP_GLSL}
      vec3 lampOn(vec3 p, vec3 n, vec3 view, vec3 skin, vec3 through){
        vec3 sum = vec3(0.);
        for (int i = 0; i < 4; i++) {
          vec4 power = uStudioColor[i]; if (power.r + power.g + power.b <= 0.) continue;
          vec3 way = uStudioAt[i].xyz - p; float far = max(length(way), 1e-3), r = uStudioAt[i].w; way /= far;
          float cone = smoothstep(uStudioAim[i].w, max(power.w, uStudioAim[i].w + 1e-4), dot(-way, uStudioAim[i].xyz)), a = dot(n, way), b = dot(n, view);
          sum += power.rgb*cone/(far*far + r*r + .02)*(a*b > 0. ? skin*abs(a) : through*abs(a))*1.7;
        }
        return sum;
      }` : 'vec3 lampOn(vec3 p, vec3 n, vec3 view, vec3 skin, vec3 through){ return vec3(0.); }';
  const wood = new three.ShaderMaterial({
    uniforms, vertexShader: woodShader,
    fragmentShader: /* glsl */ `
      ${AIR_GLSL}
      ${LAMPS}
      ${SHADE_GLSL}
      uniform sampler2D uNoise; uniform sampler2D uSlope; uniform vec3 uBark; varying vec3 vWorld; varying vec3 vN; varying vec3 vRound; varying vec3 vBark; varying float vThin;
      void main(){
        vec3 n = normalize(vN), view = normalize(cameraPosition - vWorld), around = normalize(cross(vec3(0., 1., .01), n)), up = cross(n, around);
        // 树皮竖着裂：绕一圈细、顺着长，粗的地方才看得出
        float a = atan(vRound.x, vRound.z), thick = smoothstep(.012, .09, vBark.z); vec2 at = vec2(a*.62, vBark.x*.42 + vBark.y*7.), fine = vec2(a*1.9, vBark.x*1.5 + vBark.y*3.);
        float big = texture2D(uNoise, at).g*.6 + texture2D(uNoise, fine).g*.4, crack = smoothstep(.36, .62, big);
        vec2 tilt = (texture2D(uSlope, at).rg - .5) + .6*(texture2D(uSlope, fine).rg - .5);
        n = normalize(n - (around*tilt.x + up*tilt.y*.35)*thick*5.);
        vec3 skin = uBark*mix(.8, mix(.32, 1.25, crack), thick);
        skin = mix(skin, vec3(.075, .1, .03), thick*smoothstep(.55, .85, texture2D(uNoise, vWorld.xz*.7 + vBark.x*.2).g + .35*n.y + .25*exp(-vBark.x*1.4) - .12)*.7);   // 朝上、靠根的地方有点青苔
        float lit = sunAt(vWorld, max(vThin*1.2, .1)), deep = .55 + .45*smoothstep(0., .8, vBark.x);
        vec3 color = skin*(uSunColor*lit*max(dot(n, uSun), 0.)*1.7 + skyOn(n)*deep) + lampOn(vWorld, n, view, skin, vec3(0.));
        color += uSunColor*lit*skin*.5*pow(1. - max(dot(n, view), 0.), 3.)*max(dot(-view, uSun), 0.);   // 逆光时枝条镶一道边
        gl_FragColor = vec4(throughAir(color, cameraPosition, vWorld), 1.);
      }`,
  });
  const leafSkin = /* glsl */ `
      ${AIR_GLSL}
      ${LAMPS}
      uniform vec3 uGreen; uniform vec3 uYoung; varying vec3 vWorld; varying vec3 vN; varying vec3 vCrown; varying vec4 vLeaf; varying vec3 vTone; varying float vNew;
      void main(){
        float x = abs(vLeaf.x), y = clamp(vLeaf.y, 0., 1.), rim = smoothstep(.1, .95, vLeaf.z);
        vec3 view = normalize(cameraPosition - vWorld), n = normalize(vN); if (dot(n, view) < 0.) n = -n;
        bool back = !gl_FrontFacing;
        // 深浅三种混着，少数几片发黄；嫩的时候又黄又亮
        vec3 skin = uGreen*mix(vec3(.62, .72, .7), vec3(1.25, 1.15, .95), vTone.x); skin = mix(skin, uGreen*vec3(1.9, 1.35, .7), step(.93, vTone.y)*.7);
        skin = mix(uYoung*(.85 + .3*vTone.x), skin, smoothstep(.45, 1.1, vLeaf.w - .25*(vTone.y - .5)));
        skin = mix(uYoung*vec3(.75, .3, .45), skin, smoothstep(.02, .3, vNew));                       // 芽苞外面是褐红的
        if (back) skin = mix(skin, vec3(dot(skin, vec3(.3, .6, .1)))*vec3(1.25, 1.35, 1.2), .45)*1.25;       // 背面发白
        float vein = exp(-x*x*420.) + .45*smoothstep(.75, 1., sin((y - x*.75)*44.))*(1. - y*.5); vein *= 1. - smoothstep(.25, .8, fwidth(y)*7.);   // 叶脉，近了才看得见
        vec3 through = skin*vec3(.92, 1., .42)*(1. - .4*vein); skin *= 1. + .3*vein;
        vec3 soft = normalize(n*.55 + vCrown*.62);                                                    // 一片叶子朝哪边都有，整棵树的明暗跟着树冠走，才有一团一团的体积
        float facing = dot(n, uSun), same = facing > 0. ? 1. : 0., deep = mix(.3, 1., rim), lit = vTone.z*mix(.5, 1., rim);
        float roof = clamp(.5 + .6*dot(vCrown, uSun), .18, 1.);
        vec3 h = normalize(uSun + view);
        vec3 color = uSunColor*lit*(skin*(max(facing, 0.)*.75 + .5*max(dot(soft, uSun), 0.))*1.5 + through*(1. - same)*(.25 + .75*abs(facing))*(.75 + 1.2*pow(max(dot(-view, uSun), 0.), 3.))*mix(.7, 1., roof) + .055*pow(max(dot(n, h), 0.), 26.))
          + skin*skyOn(soft)*deep*.85 + lampOn(vWorld, n, view, skin, through*.6)*deep;
        gl_FragColor = vec4(throughAir(color, cameraPosition, vWorld), 1.);
      }`;
  const leafMaterial = (bud: string, shadow: boolean) => new three.ShaderMaterial({uniforms: shadow ? without : uniforms, side: three.DoubleSide, defines: shadow ? {FOR_SHADOW: ''} : {}, vertexShader: leafShader.replace(/BUD/g, bud), fragmentShader: shadow ? 'void main(){ gl_FragColor = vec4(1.); }' : leafSkin});
  const without = Object.fromEntries(Object.entries(uniforms).filter(([name]) => name !== 'uShadowMap'));   // 画影子图时不能同时读它
  const woodDepth = new three.ShaderMaterial({uniforms: without, defines: {FOR_SHADOW: ''}, vertexShader: woodShader, fragmentShader: 'void main(){ gl_FragColor = vec4(1.); }'});
  const leaves = leafMaterial('.17', false), leavesFar = leafMaterial('0.', false), leafDepth = leafMaterial('.17', true), leafDepthFar = leafMaterial('0.', true);

  // ---- 每种长相四档：跟前的叶子一片片，越远越少越大
  const byte = (v: number) => Math.round(Math.min(1, Math.max(-1, v)) * 127);
  /** 枝条画成一节节的管子 */
  const pipes = (branches: Branch[], deepest: number, sides: number[]) => {
    const at: number[] = [], out: number[] = [], own: number[] = [], faces: number[] = [];
    for (const {points, radii, level, soft, beat, rank} of branches) {
      if (level > deepest) continue;
      const many = sides[level]!;
      let side: V3 = [1, 0, 0];
      points.forEach((p, i) => {
        const way = unit(add(points[Math.min(i + 1, points.length - 1)]!, scale(points[Math.max(i - 1, 0)]!, -1)));
        side = unit(add(side, scale(way, -dot(side, way)))); if (!Number.isFinite(side[0]) || Math.hypot(...side) < 0.5) side = unit(cross(way, [0.3, 0.2, 1]));
        const up = cross(way, side), from = at.length / 3;
        for (let k = 0; k < many; k += 1) {
          const a = (k / many) * Math.PI * 2;
          at.push(...p); out.push(...add(scale(side, Math.cos(a)), scale(up, Math.sin(a))).map(byte), 0);
          own.push(radii[i]!, soft[i]!, beat[i]!, level < 3 ? 0 : rank);
          if (i) { const b = from + k, c = from + ((k + 1) % many); faces.push(b - many, c - many, c, b - many, c, b); }
        }
      });
    }
    const geometry = new three.BufferGeometry();
    geometry.setAttribute('position', new three.Float32BufferAttribute(at, 3));
    geometry.setAttribute('aOut', new three.BufferAttribute(new Int8Array(out), 4, true));
    geometry.setAttribute('aWood', new three.Float32BufferAttribute(own, 4));
    geometry.setIndex(faces);
    return geometry;
  };
  /** 细枝上的叶子。shape 是半边叶子的轮廓：离叶柄多远、多宽 */
  const foliage = (branches: Branch[], many: number, shape: [number, number][]) => {
    const twigs = branches.filter(one => one.level >= 3 && one.soft[0]! > 0), spots: {at: V3; way: V3; soft: number; beat: number}[] = [];
    for (let i = 0; i < many; i += 1) {
      const one = twigs[Math.floor(((i + random()) / many) * twigs.length)]!, u = (one.level === 3 ? 0.45 + 0.55 * random() : random() ** 0.8) * (one.points.length - 1), k = Math.min(one.points.length - 2, Math.floor(u)), f = u - k;
      const a = one.points[k]!, b = one.points[k + 1]!, ahead = unit(add(b, scale(a, -1))), turn = random() * 6.28, side = unit(cross(ahead, [Math.cos(turn), Math.sin(turn * 1.7), Math.sin(turn)]));
      const way = unit(add(scale(ahead, 0.65), side)), away = 0.0015 * random();
      spots.push({at: add(add(scale(a, 1 - f), scale(b, f)), scale(way, away)), way, soft: mix(one.soft[k]!, one.soft[k + 1]!, f), beat: mix(one.beat[k]!, one.beat[k + 1]!, f)});
    }
    const middle = scale(spots.reduce((sum, {at}) => add(sum, at), [0, 0, 0] as V3), 1 / spots.length), reachOut = spots.map(({at}) => Math.hypot(at[0] - middle[0], (at[1] - middle[1]) * 1.15, at[2] - middle[2])), widest = [...reachOut].sort((a, b) => a - b)[Math.floor(many * 0.96)]!;
    const corners = shape.flatMap(([y, x]) => (x ? [[-x, y], [x, y]] : [[0, y]])), each = corners.length;
    const at = new Float32Array(many * each * 3), leaf_ = new Int16Array(many * each * 4), face = new Int8Array(many * each * 4), point = new Int8Array(many * each * 4), faces: number[] = [];
    const strip: number[] = []; let last = [0];
    for (let i = 1, k = 1; i < shape.length; i += 1) {
      const now = shape[i]![1] ? [k, k + 1] : [k]; k += now.length;
      if (last.length === 1) strip.push(last[0]!, now[1]!, now[0]!); else if (now.length === 1) strip.push(last[0]!, last[1]!, now[0]!); else strip.push(last[0]!, last[1]!, now[1]!, last[0]!, now[1]!, now[0]!);
      last = now;
    }
    spots.forEach((one, i) => {
      const away = unit(add(one.at, scale(middle, -1))), rim = clamp01(reachOut[i]! / widest), dice = random() * 2 - 1;
      corners.forEach(([x, y], k) => {
        const v = i * each + k;
        at.set(one.at, v * 3); leaf_.set([x!, y!, dice, one.beat * 2 - 1].map(n => Math.round(n * 32767)), v * 4); face.set([...away, rim].map(byte), v * 4); point.set([...one.way, one.soft * 2 - 1].map(byte), v * 4);
      });
      for (const f of strip) faces.push(i * each + f);
    });
    const geometry = new three.BufferGeometry();
    geometry.setAttribute('position', new three.BufferAttribute(at, 3));
    geometry.setAttribute('aLeaf', new three.BufferAttribute(leaf_, 4, true));
    geometry.setAttribute('aFace', new three.BufferAttribute(face, 4, true));
    geometry.setAttribute('aPoint', new three.BufferAttribute(point, 4, true));
    geometry.setIndex(faces);
    return geometry;
  };
  const LEVELS = [
    {deepest: 4, sides: [14, 8, 6, 4, 3], leaves: 24000, shape: [[0, 0], [0.2, 0.035], [0.31, 0.27], [0.47, 0.47], [0.66, 0.42], [0.85, 0.19], [1, 0]] as [number, number][], big: 1},
    {deepest: 4, sides: [8, 5, 4, 3, 3], leaves: 5600, shape: [[0, 0], [0.42, 0.55], [1, 0]] as [number, number][], big: 1.95},
    {deepest: 3, sides: [5, 4, 3, 3, 3], leaves: 1700, shape: [[0, 0], [0.42, 0.6], [1, 0]] as [number, number][], big: 3.3},
    {deepest: 3, sides: [3, 3, 3, 3, 3], leaves: 620, shape: [[0, 0], [0.42, 0.65], [1, 0]] as [number, number][], big: 5},
  ];

  // ---- 种下去
  const spots = trees.map(one => ({x: one.at[0], z: one.at[1], tall: one.tall ?? height, turn: one.turn ?? random() * 6.28, tone: random(), late: random()}));
  for (let i = 0, tries = 0; i < count && tries < count * 30; tries += 1) {
    const r = reach * Math.sqrt(random()), a = random() * 6.28, x = center[0] + r * Math.cos(a), z = center[2] + r * Math.sin(a), tall = height * (0.7 + 0.55 * random());
    if (clear.some(({at, radius}) => Math.hypot(x - at[0], z - at[2]) < radius) || spots.some(one => Math.hypot(one.x - x, one.z - z) < (one.tall + tall) * 0.2 * (0.6 + 0.4 * spread))) continue;
    spots.push({x, z, tall, turn: random() * 6.28, tone: random(), late: random()}); i += 1;
  }
  const meshes: THREE.Mesh<THREE.BufferGeometry, THREE.Material>[] = [], owned: {dispose(): void}[] = [wood, woodDepth, leaves, leavesFar, leafDepth, leafDepthFar];
  const beds = new Map<string, {kind: number; level: number; list: typeof spots}>();
  spots.forEach((one, i) => {
    const far = Math.hypot(one.x - center[0], one.z - center[2]), level = far < near ? 0 : far < near * 2.8 ? 1 : far < near * 5 ? 2 : 3, kind = i % kinds;
    // 跟前的一棵棵单独画，看不见的整棵省掉；远处的八个方向各归一堆
    const key = level ? `${kind} ${level} ${Math.floor((Math.atan2(one.z - center[2], one.x - center[0]) / 6.2832 + 0.5) * 7.999)}` : `${i}`;
    const bed = beds.get(key) ?? {kind, level, list: []}; bed.list.push(one); beds.set(key, bed);
  });
  const bases = new Map<string, [THREE.BufferGeometry, THREE.BufferGeometry]>();
  const plant = (kind: number, level: number, list: typeof spots) => {
    const plan = LEVELS[level]!, base = bases.get(`${kind} ${level}`) ?? [pipes(shapes[kind]!, plan.deepest, plan.sides), foliage(shapes[kind]!, plan.leaves, plan.shape)] as [THREE.BufferGeometry, THREE.BufferGeometry];
    bases.set(`${kind} ${level}`, base);
    const root = new three.InstancedBufferAttribute(new Float32Array(list.flatMap(one => [one.x, ground(one.x, one.z), one.z, one.tall])), 4), box = new three.Box3();
    const tree = new three.InstancedBufferAttribute(new Float32Array(list.flatMap(one => [one.turn, one.tone, one.late, size * plan.big * Math.sqrt(one.tall / height)])), 4);
    for (const one of list) { const y = ground(one.x, one.z); box.expandByPoint(new three.Vector3(one.x - one.tall * 0.5, y, one.z - one.tall * 0.5)).expandByPoint(new three.Vector3(one.x + one.tall * 0.5, y + one.tall * 1.05, one.z + one.tall * 0.5)); }
    return base.map((part, which) => {
      const geometry = new three.InstancedBufferGeometry();
      geometry.index = part.index;
      for (const [name, value] of Object.entries(part.attributes)) geometry.setAttribute(name, value);
      geometry.setAttribute('aRoot', root); geometry.setAttribute('aTree', tree);
      geometry.instanceCount = list.length;
      const mesh = new three.Mesh<THREE.BufferGeometry, THREE.Material>(geometry, which ? (level ? leavesFar : leaves) : wood);
      box.getCenter(mesh.position);   // 树的位置都是世界坐标，这里只给排先后和取舍用
      geometry.boundingSphere = new three.Sphere(new three.Vector3(), box.getSize(new three.Vector3()).length() / 2);
      mesh.userData.depth = which ? (level ? leafDepthFar : leafDepth) : woodDepth;
      mesh.onBeforeRender = renderer => { uniforms.uTall!.value = renderer.getRenderTarget()?.height ?? 720; };
      owned.push(geometry);
      return mesh;
    });
  };
  // 影子落在草上本来就是糊的：投影子的另种一份，用省一档的树，不分方向，画的次数少，快得多
  const shade = new Map<string, {kind: number; level: number; list: typeof spots}>();
  for (const {kind, level, list} of beds.values()) {
    meshes.push(...plant(kind, level, list));
    const less = Math.min(level + 1, 3), key = `${kind} ${less}`, all = shade.get(key) ?? {kind, level: less, list: []};
    all.list.push(...list); shade.set(key, all);
  }
  const casters = [...shade.values()].flatMap(({kind, level, list}) => plant(kind, level, list)).map(mesh => ({mesh}));
  for (const pair of bases.values()) owned.push(...pair);

  return {
    meshes, uniforms,
    /** 传给 createShadow：谁投影子 */
    casters,
    /** 每棵树站在哪、多高。前几棵就是点名种的 */
    spots,
    /** 第 i 棵树的枝梢都在哪，由低到高（没风的时候）：镜头凑近看哪一枝、鸟落哪、灯笼挂哪，从这里挑 */
    tips(i: number): V3[] {
      const {x, z, tall, turn} = spots[i]!, c = Math.cos(turn), s = Math.sin(turn), y = ground(x, z);
      return shapes[i % kinds]!.filter(one => one.level === 4).map(one => one.points[one.points.length - 1]!).map(p => [x + tall * (c * p[0] + s * p[2]), y + tall * p[1], z + tall * (c * p[2] - s * p[0])] as V3).sort((a, b) => a[1] - b[1]);
    },
    /** 时间从 air 走，风和长叶子都是，不用每帧更新 */
    dispose() { for (const one of owned) one.dispose(); },
  };
}
