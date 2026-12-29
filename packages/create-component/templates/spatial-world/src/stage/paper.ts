/**
 * 纸：把 createPicture 拍的画面变成一张真的纸，能沿着线折、能卷着揭走、能撕成两半。纸背、厚度、亮边、折痕的明暗、纸投下的影子都自带。
 *
 *   const paper = createPaper(stage, old.texture, {folds: [{at: [0, 0], out: 90, toward: -1}]});
 *   objects: [old.mesh, ...paper.objects, …]             // 新场景照常放在后面，纸离开以后它就露出来
 *   paper.cover(path.cameraAt(t));                        // 贴在镜头前，正好盖满画面；或者 paper.put([0, 1, 0], 2) 放进世界
 *   paper.shape({folds: [press(2, 3.2, t)]});             // 折：每道折线折到几成，0 到 1。press 是手折的快慢，在 crease.ts
 *   paper.shape({curl: 2.4 * ease(2, 3.5, t)});           // 卷着揭走：1 是整张都揭起来了，2.4 已经出了画面
 *   paper.shape({rip: 2.4 * ease(2, 4, t), edge: 0});     // 撕开：建的时候传 rip: true。1 是撕到底，2.4 是右半张全走了
 *   paper.resize(width, height);
 *
 * 平放的时候和原来的画面一模一样，所以从哪一刻开始动都没有接缝。shape 里的 paper 从 0 到 1，画面就慢慢有了纸的纹理，也开始吃新世界的光；不写的话，cover 是 0，put 是 1。
 * 纸是薄的：举在窗前、灯前，从背光那面看也是暖暖地亮着，隐约看得见另一面的字，不用另外打光。
 * 纸上的坐标：正中是 [0, 0]，画面高是 1。折线按折的先后写，后一道写的是前面都折好以后的位置，压在一起的几层会一起折。
 * 要折成有厚薄、能撑开的东西，自己算每个顶点，把几何体从 geometry 传进来，做法见 samples/transitions/boat.ts。
 */
import type * as THREE from 'three';
import {AIR_GLSL, createAir, DICE_GLSL, GOBO_GLSL} from './air';
import {bend, crease, cut, direction, type Fold, type Point} from './crease';
import {LAMP_GLSL} from './lamps';
import {ease} from './maths';
import {createShadow, SHADOW_GLSL} from './solids';
import type {CameraPose, Stage, V3} from './types';

const RIM = 0.004; // 四周那道亮边有多宽
const SWEEP = [[0.024, 5.1, 0.9], [0.014, 12.7, 2], [0.008, 23, 0.4]] as const; // 撕口大的弯
const sweep = (y: number) => SWEEP.reduce((sum, [size, often, from]) => sum + size * Math.sin(y * often + from), 0);

const TORN = /* glsl */ `
  float ragged(float y){   // 先是大的弯，再加小的牙。有的地方顺着纹理撕得光，有的地方毛
    vec4 a = textureLod(uNoise, vec2(y*.62, .31), 0.), b = textureLod(uNoise, vec2(y*1.7, .67), 0.);
    return ${SWEEP.map(([size, often, from]) => `${size}*sin(y*${often.toFixed(1)} + ${from.toFixed(1)})`).join(' + ')} + (a.g - .5)*.03 + (b.b - .5)*.009*smoothstep(.3, .75, a.r);
  }
  /** 左半张的纸芯比画面多出一截白，这是它有多宽：有的地方一丝，有的地方一大块 */
  float breadth(float y){ return .004 + .05*pow(textureLod(uNoise, vec2(y*.8, .11), 0.).r, 1.6) + (textureLod(uNoise, vec2(y*4., .43), 0.).b - .5)*.006; }
`;

const FACE = (count: number, letter: boolean, torn: boolean, input: {declare?: string; surface?: string; through?: number; move?: unknown}, lamps: boolean) => /* glsl */ `
  uniform sampler2D uNoise; uniform vec2 uSize; uniform vec3 uRip;   // uRip：撕到多低、撕口推到哪、一个像素多大
  varying vec2 vSheet; varying vec3 vWorld; varying vec3 vFacing; varying float vHalf;
  ${torn ? /* glsl */ `
  ${TORN}
  /** 纸芯外面扯出来的细毛：大多是贴着边的短绒，偶尔一根长的，都弯着 */
  float hairs(vec2 p){
    float seen = 0.;
    for (int i = 0; i < 2; i++) for (int j = -2; j <= 2; j++) {
      float size = .0042 + .0023*float(i), row = floor(p.y/size) + float(j);
      vec4 r = textureLod(uNoise, vec2(row*37.5, float(i)*83.5 + .5)/256., 0.);
      float y = (row + r.r)*size, turn = (r.g - .5)*4.4, far = .002 + .018*pow(r.b, 5.);
      vec2 d = p - vec2(ragged(y) + uRip.y + breadth(y) - .002, y);
      float along = dot(d, vec2(cos(turn), sin(turn))), across = dot(d, vec2(-sin(turn), cos(turn))) + (r.a - .5)*160.*along*along;
      seen = max(seen, (.35 + .4*r.a)*(1. - smoothstep(.0001, .0001 + uRip.z*.7, abs(across)))*step(0., along)*(1. - smoothstep(far*.4, far, along)));
    }
    return seen;
  }
  float pulpy(vec2 p){ return textureLod(uNoise, p*vec2(6., 23.), 0.).b; }   // 有的地方撕得薄，边上半透明
  /** 撕口两边各留哪些像素。右半张没撕开时，正好盖住左半张多出来的纸芯 */
  float kept(vec2 p, out float over, out float core){
    over = p.x - ragged(p.y) - uRip.y + (textureLod(uNoise, p*vec2(2.1, 5.3), 0.).b - .5)*.005;   // 离撕口多远，往右是正
    core = (breadth(p.y) + (textureLod(uNoise, p*vec2(5., 11.), 0.).b - .5)*.003)*smoothstep(0., .15, p.y - uRip.x);   // 往撕口尖上收窄
    if (vHalf > 0. || p.y < uRip.x) return vHalf > 0. ? .5 + over/uRip.z : 1.;
    float inside = .5 + (core - over)/(uRip.z*2. + .0025*pulpy(p));
    return inside > 0. || over - core > .02 ? inside : hairs(p)*smoothstep(.15, .2, p.y - uRip.x);   // 刚撕开的那一段两半还贴着，细毛会穿过去
  }
  #define KEPT float over, core, alpha = clamp(kept(p, over, core), 0., 1.);` : '#define KEPT const float alpha = 1.;'}
  #ifndef DEPTH
  ${AIR_GLSL}
  ${SHADOW_GLSL}
  ${DICE_GLSL} ${GOBO_GLSL}
  ${lamps ? LAMP_GLSL : ''}
  uniform sampler2D uPicture; uniform vec3 uLamp; uniform float uFlat; uniform float uPaper; uniform vec4 uLine[${count}]; uniform vec2 uBent[${count}];   // uBent：折到几成、翻过去的那片有多长
  uniform ${letter ? 'sampler2D' : 'vec3'} uBack;
  ${input.declare ?? ''}
  void main(){
    vec2 p = (vSheet - .5)*uSize, at = p/(uSize - ${2 * RIM}) + .5;   // at 是画面坐标，左下角 0，右上角 1
    KEPT
    bool front = gl_FrontFacing;
    vec3 n = normalize(front ? vFacing : -vFacing), view = normalize(cameraPosition - vWorld);
    vec4 pulp = textureLod(uNoise, p*vec2(2.1, 5.3), 0.); float cloud = textureLod(uNoise, p*1.9, 0.).g;
    float grit = textureLod(uNoise, p*vec2(7., 13.), 0.).b - textureLod(uNoise, p*vec2(7., 13.) + vec2(-.02, .02), 0.).b;   // 纸面的起伏，光从左上方来
    vec3 white = vec3(1.02, .98, .9)*(.96 + .08*cloud), picture = texture2D(uPicture, at).rgb, glow = vec3(0.);
    ${letter ? 'vec3 back = texture2D(uBack, vec2(at.x, 1. - at.y)).rgb;' : 'vec3 back = uBack*white;'}
    vec3 ink = min(texture2D(uPicture, at, .4).rgb*1.2, 1.), words = ${letter ? 'texture2D(uBack, vec2(at.x, 1. - at.y), .4).rgb' : 'uBack'};
    ink = front ? words : ink;   // 另一面印的东西，隔着纸有点糊
    vec3 seen = front ? picture : back*mix(vec3(1.), ink, .08);   // 纸背隐约透出画来
    // 折痕：正在折的时候两边一大段都泛白，压平以后只留一条细线
    float soft = 0., sharp = 0., groove = 0.; vec2 q = p;
    for (int i = 0; i < ${count}; i++) {
      float d = dot(q - uLine[i].xy, uLine[i].zw), on = uBent[i].x, reach = uBent[i].y;
      soft = max(soft, 4.*on*(1. - on)*exp(-d*d/(reach*reach*(d > 0. ? .14 : .035))));
      float near = (1. - smoothstep(0., max(fwidth(d)*2., .004), abs(d)))*smoothstep(0., .03, on);
      groove += near*(d > 0. ? 1. : -1.); sharp = max(sharp, near*on);
      if (d > 0.) q -= 2.*d*uLine[i].zw;
    }
    float slant = 1. - abs(dot(n, view));
    vec2 margin = uSize*.5 - abs(p); float inner = min(margin.x, margin.y), px = max(fwidth(inner), 1e-5);
    float rim = 1. - smoothstep(${RIM} - px*.5, ${RIM} + px*.5, inner);
    seen = mix(seen, white*.5, clamp(front ? soft*.62 + slant*slant*slant*.5 : 0., 0., .9));
    seen = mix(seen*(1. + .22*groove), white*.8, max(sharp*(.25 + .5*pulp.r), rim*.9));
    ${torn ? /* glsl */ `
    if (vHalf < 0. && front) {   // 撕口露出来的纸芯
      float out_ = clamp(over/max(core, 1e-4), 0., 1.2), torn = textureLod(uNoise, p*vec2(9., 3.), 0.).b;
      white *= (1. + .3*grit + .16*(torn - .5))*(1. - .5*exp(-max(over, 0.)/.0016))*mix(1., .86, smoothstep(-.04, .04, out_ - .35 - .5*pulp.r))*(1. - .3*smoothstep(.55, 1.15, out_));
      seen = mix(seen, white, step(uRip.x, p.y)*smoothstep(-uRip.z, uRip.z, over));
    }` : ''}
    ${input.surface ?? ''}
    float dapple = uPaper > 0. ? mix(1., throughGobo(vWorld), uPaper) : 1.;   // 窗格、树叶的影子落在纸上，纸弯它也弯
    float shade = (.4 + .6*max(dot(n, uLamp), 0.)/uFlat*calm(sunlight(vWorld, n))*dapple)*(1. + .3*${torn ? 'max(uPaper, .6*smoothstep(0., .25, uSize.y*.5 - uRip.x))' : 'uPaper'}*grit);   // 平放时正好是 1，和原来的画面一样亮
    vec3 color = seen*shade;
    if (uPaper > 0.) {   // 新世界的天光、主光，再加上另一面受的光透过来的
      vec3 body = front ? seen/(.3 + seen) : seen;
      vec3 across = ${(input.through ?? 0.4).toFixed(3)}*vec3(1., .88, .7)*(.92 + .16*cloud)*mix(vec3(1.), ink, .85);
      vec3 light = skyOn(n)*(.5 + .5*shade) + skyOn(-n)*across, sunny = uSunColor*.8*(max(dot(n, uSun), 0.) + max(-dot(n, uSun), 0.)*across);
      light = (light + sunny*dapple)*1.7/(1. + dot(light + ${input.move ? 'uSunColor*.36' : 'sunny'}, vec3(.3, .6, .1)));   // 大晴天里也不会亮得发白；影子里照样是暗的。会鼓的纸按平着的亮度压，向光、背光两侧才分得开
      color = mix(color, throughAir(mix(body*light, color, front ? .55 : .35), cameraPosition, vWorld), uPaper);${lamps ? `
      vec3 lampLit, lampGloss, lampBack, lampRoom;
      studioLight(vWorld, n, n, view, .9, vec3(.02), lampLit, lampGloss, lampBack, lampRoom);
      color += (seen*(lampLit + lampBack*${(input.through ?? 0.4).toFixed(3)})*1.7 + lampGloss)*uPaper;` : ''}
    }
    gl_FragColor = vec4(color + glow, alpha);
    // 放在最后：先丢掉的话，旁边的像素取差时会读到乱数。贴着镜头的纸不该出现在水面和地面的倒影里
    if (alpha < .02 || (uMirror.x > .5 && (uPaper < .5 || vWorld.y < uMirror.y))) discard;
  }
  #else
  void main(){ vec2 p = (vSheet - .5)*uSize; KEPT if (alpha < .02) discard; gl_FragColor = vec4(1.); }
  #endif
`;

export function createPaper(stage: Stage, picture: THREE.Texture, input: {
  folds?: Fold[];
  /** 要不要能撕。要撕就用不了 geometry */
  rip?: boolean;
  /** 往哪边扯（度，0 朝右，-45 朝右下），卷和撕都用它 */
  pull?: number;
  /** 纸背：一个颜色，或者另一张画（例如写着字的信），翻过来以后是正的 */
  back?: V3 | THREE.Texture;
  /** 纸多大 [宽, 高]。不写就跟着画面走 */
  size?: Point;
  /** 自己算顶点的纸。要带 aSheet：每个顶点在画面上的位置，左下角 [0, 0]，右上角 [1, 1]。folds 照写，折痕靠它画 */
  geometry?: THREE.BufferGeometry;
  /** 每个顶点怎么挪，用 GLSL 写在显卡里算：main 里改 at（纸上的位置）和 facing（朝哪），declare 放它要用的函数。整张纸在动、格子又密的时候比自己算顶点快得多，做法见 sheet.ts */
  move?: {declare: string; main: string};
  /** 自己投在自己身上的影子边有多软，不写 .12。有鼓起来的东西写 .03 */
  soft?: number;
  /** 照着纸的光从哪边来：右、上、前。不写就是左上方 */
  lamp?: V3;
  /** 背着光的时候透过来多少，0 到 1，不写是 0.4。厚卡纸写 0.1 */
  through?: number;
  /** 影子要管多大一片。用 put 放大了几倍，它也写大几倍 */
  reach?: number;
  /** 加自己的 GLSL。能改 seen（纸的颜色）、glow（自发光），能读 at（画面坐标）、p、front、vWorld、soft */
  declare?: string;
  surface?: string;
  uniforms?: Record<string, {value: unknown}>;
} = {}) {
  const {three, air, noise} = stage;
  const {folds = [], back = [1, 1, 1], rip: torn = false, lamp = [-0.5, 0.52, 0.69]} = input;
  const desk = {...stage, air: createAir(three)}; // 照着纸的灯，和世界里的太阳分开
  const letter = !Array.isArray(back);
  const pull = direction(input.pull ?? -45);
  const count = Math.max(1, folds.length);
  const uniforms = {
    ...air.uniforms, uNoise: {value: noise}, uPicture: {value: picture}, uBack: {value: letter ? back : new three.Vector3(...back)}, uSize: {value: new three.Vector2(1, 1)},
    uLamp: desk.air.uniforms.uSun, uFlat: {value: lamp[2] / Math.hypot(...lamp)}, uPaper: {value: 0}, uVeil: {value: 0}, uRip: {value: new three.Vector3(9, 0, 1 / 1080)}, uBent: {value: Array.from({length: count}, (_, i) => new three.Vector2(0, folds[i]?.reach ?? 1))},
    uLine: {value: Array.from({length: count}, (_, i) => new three.Vector4(...(folds[i]?.at ?? [0, 0]), ...direction(folds[i]?.out ?? 0)))},
    uShadowMap: {value: null as THREE.Texture | null}, uShadowMatrix: {value: new three.Matrix4()}, uShadowOn: {value: new three.Vector3()}, ...input.uniforms,
  };
  const geometry = input.geometry ?? new three.BufferGeometry();
  const make = (defines: Record<string, string>) => new three.ShaderMaterial({
    uniforms, defines, side: three.DoubleSide, alphaToCoverage: torn, // 撕口的毛边靠它才不起锯齿
    vertexShader: /* glsl */ `
      attribute vec2 aSheet; ${torn ? 'attribute float aHalf;' : 'const float aHalf = 0.;'} varying vec2 vSheet; varying vec3 vWorld; varying vec3 vFacing; varying float vHalf;
      ${input.move?.declare ?? ''}
      void main(){ vec3 at = position, facing = normal; ${input.move?.main ?? ''} vSheet = aSheet; vHalf = aHalf; vFacing = mat3(modelMatrix)*facing; vWorld = (modelMatrix*vec4(at, 1.)).xyz; gl_Position = projectionMatrix*viewMatrix*vec4(vWorld, 1.); }`,
    fragmentShader: FACE(count, letter, torn, input, Boolean(air.lamps)),
  });
  const [material, depth] = [make({}), make({DEPTH: ''})];
  const mesh = new three.Mesh<THREE.BufferGeometry, THREE.Material>(geometry, material);
  mesh.renderOrder = -100; // 先画纸，被它盖住的世界就不用算了
  mesh.userData.depth = depth;
  /** 纸投在后面那个世界上的影子：一层看不见的膜，只有影子落到的地方变暗。纸进了世界就没有了 */
  const plain = new three.PlaneGeometry(1, 1);
  const veil = new three.Mesh(plain, new three.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false,
    vertexShader: `uniform vec2 uSize; varying vec3 vWorld; varying vec2 vSpot;
      void main(){
        vec3 spot = vec3(position.xy*uSize*1.3, -.03), eye = (inverse(modelMatrix)*vec4(cameraPosition, 1.)).xyz;
        vSpot = mix(eye.xy, spot.xy, eye.z/(eye.z - spot.z));   // 从镜头看过去，正好挡着纸上的哪一点
        vWorld = (modelMatrix*vec4(spot, 1.)).xyz; gl_Position = projectionMatrix*viewMatrix*vec4(vWorld, 1.);
      }`,
    fragmentShader: `${torn ? `uniform sampler2D uNoise; uniform vec3 uRip; ${TORN}` : ''} ${SHADOW_GLSL} uniform vec3 uLamp; uniform float uVeil; varying vec3 vWorld; varying vec2 vSpot;
      void main(){
        float dark = 1. - calm(sunlight(vWorld, uLamp));
        ${torn ? 'if (vSpot.y > uRip.x) dark = .8*dark + .8*exp(-max(vSpot.x - ragged(vSpot.y) - uRip.y - breadth(vSpot.y) - .008, 0.)/.026)*smoothstep(0., .12, vSpot.y - uRip.x);   // 贴着撕口的地方，光照不进去' : ''}
        gl_FragColor = vec4(.01, .012, .03, uVeil*dark);
      }`,
  }));
  veil.renderOrder = 900;
  const from = {value: 2};
  const mask = new three.Mesh(plain, new three.ShaderMaterial({
    uniforms: {uFrom: from}, colorWrite: false,
    vertexShader: 'uniform float uFrom; void main(){ gl_Position = vec4(mix(uFrom, 1., position.x + .5), position.y*2., -1., 1.); }', fragmentShader: 'void main(){ gl_FragColor = vec4(1.); }',
  }));
  mask.renderOrder = -100;
  mesh.frustumCulled = veil.frustumCulled = mask.frustumCulled = false;
  const shadow = createShadow(desk, [{mesh}], {center: [0, 0, 0], reach: input.reach ?? 1.1, size: 2048, soft: input.soft ?? 0.12});
  shadow.cover({uniforms});
  const group = new three.Group();
  group.matrixAutoUpdate = false;
  group.add(mesh, veil);

  type Creases = ReturnType<ReturnType<typeof cut>['creasesOf']>;
  let points: {at: Point; half: number; creases: Creases}[] = [];
  let corners = 0;
  const build = (size: Point) => {
    uniforms.uSize.value.set(...size);
    if (input.geometry) return;
    const {cells, creasesOf, reach} = cut(size, folds);
    reach.forEach((far, i) => { uniforms.uBent.value[i]!.y = far; });
    const [known, lists, index] = [new Map<string, number>(), new Map<number, Creases>(), [] as number[]];
    points = [];
    for (const half of torn ? [-1, 1] : [0]) {
      for (const {ring, side} of cells) {
        if (!lists.has(side)) lists.set(side, creasesOf(side));
        const ids = ring.map(at => {
          const key = `${half} ${side} ${at[0].toFixed(5)} ${at[1].toFixed(5)}`;
          if (!known.has(key)) known.set(key, points.push({at, half, creases: lists.get(side)!}) - 1);
          return known.get(key)!;
        });
        for (let k = 2; k < ids.length; k += 1) index.push(ids[0]!, ids[k - 1]!, ids[k]!);
      }
    }
    corners = index.length;
    geometry.dispose();
    geometry.setIndex(index);
    geometry.setAttribute('position', new three.BufferAttribute(new Float32Array(points.length * 3), 3));
    geometry.deleteAttribute('normal');
    geometry.setAttribute('aSheet', new three.BufferAttribute(Float32Array.from(points.flatMap(({at}) => [at[0] / size[0] + 0.5, at[1] / size[1] + 0.5])), 2));
    if (torn) geometry.setAttribute('aHalf', new three.BufferAttribute(Float32Array.from(points, one => one.half), 1));
  };
  build(input.size ?? [1, 1]);

  const place = new three.Matrix4();
  const [eye, ahead, up, sun] = Array.from({length: 4}, () => new three.Vector3()) as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
  const [spin, euler] = [new three.Quaternion(), new three.Euler()];
  let [held, given] = [0, undefined as number | undefined]; // 放进世界里的就是一张纸，贴在镜头前的先是画面
  const soak = () => {
    const paper = given ?? held;
    uniforms.uPaper.value = paper;
    uniforms.uVeil.value = 0.46 * (1 - paper);
    veil.visible = paper < 1;
  };
  const settle = (world: number) => {
    held = world;
    soak();
    desk.air.uniforms.uSun.value.copy(sun);
    group.matrixWorldNeedsUpdate = true;
    shadow.refresh(ahead.toArray() as V3);
  };
  return {
    objects: [shadow.mesh, group] as THREE.Object3D[], uniforms,
    /** 纸上的坐标换到世界里：vector.applyMatrix4(paper.matrix)，要跟着纸走的东西用它 */
    matrix: group.matrix,
    /** 撕开以后画里看不见的那一边不用画，省时间：old.add(paper.mask) */
    mask,
    /** 贴在镜头前。away 是 1 正好盖满画面，1.2 就退远一点，四边露出来；turn 是再转多少 */
    cover(pose: CameraPose, away = 1, turn: V3 = [0, 0, 0]) {
      place.lookAt(eye.set(...pose.eye), ahead.set(...pose.look), up.set(...pose.up));
      sun.set(...lamp).transformDirection(place);
      ahead.sub(eye).normalize().multiplyScalar((0.5 * away) / Math.tan((pose.fov * Math.PI) / 360)).add(eye); // away 是 1 的时候，画面高正好是 1
      group.matrix.makeRotationFromEuler(euler.set(...turn)).premultiply(place.setPosition(ahead));
      settle(0);
    },
    /** 放进世界里：在哪，放大几倍，怎么转 */
    put(at: V3, size = 1, turn: V3 = [0, 0, 0]) {
      group.matrix.compose(ahead.set(...at), spin.setFromEuler(euler.set(...turn)), up.set(size, size, size));
      sun.set(...lamp).normalize();
      settle(1);
    },
    /** 每帧调用。edge 是撕口在哪：-1 最左，0 正中，1 最右；lift 是撕口翘多高；arch 是左右两边往前弓多少 */
    shape({folds: done = [], curl = 0, rip = 0, edge = 0, lift = 0.03, arch = 0, paper}: {folds?: number[]; curl?: number; rip?: number; edge?: number; lift?: number; arch?: number; paper?: number}) {
      const [wide, tall] = uniforms.uSize.value.toArray() as Point;
      const start = -(Math.abs(pull[0]) * wide + Math.abs(pull[1]) * tall) / 2;
      const [low, tear] = [tall / 2 - rip * tall, edge * (wide / 2 - RIM)]; // 撕到多低、撕口推到哪
      const peel = (p: number[], begin: number, far: number, more = 0) => far > 0 && bend(p, [p[0]!, p[1]!], [pull[0] * (begin + far), pull[1] * (begin + far)], [-pull[0], -pull[1]], 2.75 + more, 0.1 + 0.05 * ease(0.2, 1.2, far)); // 卷到大半圈就不再卷，直直地甩出去
      uniforms.uBent.value.forEach((one, i) => { one.x = done[i] ?? 0; });
      given = paper;
      soak();
      uniforms.uRip.value.set(rip > 0 ? low : 9, tear, uniforms.uRip.value.z);
      from.value = rip < 2.4 ? 2 : edge + 0.2 / wide;
      if (input.geometry) return;
      const position = geometry.getAttribute('position') as THREE.BufferAttribute;
      const p = [0, 0, 0];
      points.forEach(({at: [x, y], half, creases}, i) => {
        [p[0], p[1], p[2]] = [x, y, half > 0 ? 0.0008 : 0];
        for (const line of creases) crease(p, [x, y], line, done[line.step] ?? 0);
        peel(p, start, -2 * start * curl);
        if (half > 0) {
          const [gone, across] = [rip * tall * Math.abs(pull[1]), x * pull[1] - y * pull[0]];
          peel(p, (pull[1] * tall) / 2, gone, 0.4 * Math.sin(across * 2.6 + 0.4));
          const free = (pull[1] * tall) / 2 + gone - x * pull[0] - y * pull[1]; // 已经揭起来多长。揭起来的地方软，边走边抖
          if (free > 0) p[2] += 0.04 * ease(0, 0.6, free) * Math.sin(free * 5 - rip * 5 + across * 3);
        }
        if (half < 0 && rip > 0) { // 整张松了，慢慢往前拱；靠近撕口的一条再翘起来，高低不匀
          const [near, slack] = [ease(-0.2, 0.02, x - sweep(y) - tear), ease(-0.9, 0.1, x - tear)];
          const loose = ease(0, 0.3, y - low);
          const high = lift * near * near * loose * (1 + 0.45 * Math.sin(y * 6 + 1) + 0.2 * Math.sin(y * 15));
          p[0] -= high * 0.35;
          p[2] += high + lift * loose * slack * slack * (0.8 + 0.5 * Math.sin(y * 2.6 + x * 1.5));
        }
        position.setXYZ(i, p[0]!, p[1]!, p[2]! + arch * p[0]! ** 2);
      });
      position.needsUpdate = true;
      geometry.computeVertexNormals();
      geometry.setDrawRange(0, torn && rip >= 2.4 ? corners / 2 : corners); // 右半张走了就不画了
      mesh.visible = curl < 2.4;
    },
    resize(width: number, height: number) {
      uniforms.uRip.value.z = 1.5 / height;
      const wide = width / height + 2 * RIM;
      if (!input.size && Math.abs(uniforms.uSize.value.x - wide) > 1e-6) build([wide, 1 + 2 * RIM]);
    },
    dispose() {
      for (const one of [geometry, material, depth, shadow, plain, veil.material, mask.material]) one.dispose();
    },
  };
}
