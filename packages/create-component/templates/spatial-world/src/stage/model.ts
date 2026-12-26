/**
 * 三维模型：一个 .glb 放进世界，吃同样的光、影子、反射和空气。
 *
 *   world = {models: ['car.glb'], …}                       // 文件放 public/，和图片一个用法
 *   const car = createModel(stage, {model: stage.models.car, height: 1.4});   // 立起来 1.4 高，脚底落在 y = 0，左右前后居中
 *   car.group.position.set(2, 0, 0);                       // 平移、转、放大都动 group。glTF 规定正面朝 +z，反了就 rotation.y = Math.PI
 *   const shadow = createShadow(stage, [box, ...car.parts], {…}); shadow.cover(floor, ...car.parts);
 *   car.play(t, 'Run');                                    // 模型自带动画才用，每帧调用
 *
 * 用模型自己的贴图。想换质感，把现成材质整个盖上去：createModel(stage, {model, height, ...clay()})
 * 想在原来的贴图上加几笔，传 surface，能改的和 solids 一样，另外多两个：open（缝里能见到多少天光）、alpha（只对玻璃有用）。
 * surface 里 vLocal 是模型没动时的位置，单位和世界一样，原点在脚底正中，花纹会粘在它身上。
 * 单独动一个零件：car.group.getObjectByName('Wheel')，每帧按 t 算出角度直接赋值，别累加。
 *
 * 去哪找：Poly Haven 全站 CC0；Quaternius 是 CC0 或它自己的 QAL，都能商用、不用署名；Khronos 的 glTF-Sample-Assets 每个模型许可不同，看它目录里的 LICENSE.md。
 * 下载时就把网址、作者、许可记进工程的说明里，CC BY 的要在片尾或简介署名。没写许可的，别用。
 * 多大合适：一个 1 到 3 MB、十万个三角面以内，贴到跟前拍也够。整个工程连 public/ 超过 16 MB，实时预览和 promptframe shot 就用不了。
 * 太大就瘦身，贴图缩到 1024 最见效：
 *   npx @gltf-transform/cli optimize in.glb public/car.glb --compress false --simplify false --texture-compress webp --texture-size 1024
 * --compress false 不能省，平台不收 Draco、Meshopt、KTX2 压缩过的模型。要单独转车轮之类的零件，再加 --join false --flatten false，不然零件会并成一块。
 * 发亮的东西别随便减面，表面朝向一乱，倒影就碎成折线。
 */
import type * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {clamp01} from './maths';
import {createMatter, type Matter} from './solids';
import type {Model, Stage, V3} from './types';

/** 读一个模型。动画只有自己解析才拿得到，所以先要原始文件 */
export async function readModel(assets: {bytes(name: string): Promise<ArrayBuffer>; model(name: string): Promise<THREE.Object3D>}, name: string): Promise<Model> {
  let bytes: ArrayBuffer;
  try {
    bytes = await assets.bytes(name);
  } catch {
    return {scene: await assets.model(name), clips: []}; // 拍封面时这里给一个灰盒子；文件真的不在，由它报错
  }
  const {scene, animations} = await new GLTFLoader().parseAsync(bytes, '').catch((error: unknown) => {
    throw new Error(`public/${name}.glb 打不开：${error instanceof Error ? error.message : String(error)}。`
      + '多半是下面三种情况：文件不在 public/ 里或名字对不上；它不是单个的 .glb；它用 Draco、Meshopt 或 KTX2 压缩过，平台不收。'
      + '改法：重新导出成不压缩的 .glb，贴图打包在里面，用 JPG、PNG 或 WebP。');
  });
  return {scene, clips: animations};
}

/** 把模型自带的材质翻成 surface：贴图照用，光换成世界的 */
function translate(three: typeof THREE, source: THREE.Material, geometry: THREE.BufferGeometry) {
  const from = source as Partial<THREE.MeshPhysicalMaterial>; // 别的材质种类缺哪项就当没有
  const uniforms: Record<string, {value: unknown}> = {};
  const declare: string[] = [];
  const maps: THREE.Texture[] = [];
  /** 登记一张贴图，返回取它的写法 */
  const read = (map: THREE.Texture | null | undefined, name: string) => {
    if (!map) return undefined;
    map.anisotropy = Math.max(map.anisotropy, 8); // 斜着看也清楚
    map.updateMatrix();
    maps.push(map);
    uniforms[name] = {value: map};
    uniforms[`${name}At`] = {value: map.matrix};
    declare.push(`uniform sampler2D ${name}; uniform mat3 ${name}At;`);
    const uv = `(${name}At*vec3(${map.channel === 1 ? 'vUvs.zw' : 'vUvs.xy'}, 1.)).xy`;
    return {uv, texel: `texture2D(${name}, ${uv})`};
  };
  const number = (value: number | undefined, otherwise: number) => (value ?? otherwise).toFixed(5);
  const [paint, rough, metal, open, bumps, light, coat, coatRough] = [
    read(from.map, 'uPaint'), read(from.roughnessMap, 'uRoughs'), read(from.metalnessMap, 'uMetals'), read(from.aoMap, 'uOpen'),
    read(from.normalMap, 'uBumps'), read(from.emissiveMap, 'uLights'), read(from.clearcoatMap, 'uCoat'), read(from.clearcoatRoughnessMap, 'uCoatRough'),
  ];
  const clear = from.transmission ?? 0;
  const glass = from.transparent === true || clear > 0;
  uniforms.uEmit = {value: (from.emissive?.clone() ?? new three.Color(0)).multiplyScalar(from.emissiveIntensity ?? 1)};
  declare.push(`uniform vec3 uEmit;
    /** 法线贴图：贴图的横竖两个方向在这块表面上朝哪，由相邻像素推出来 */
    vec3 relief(vec3 n, vec2 uv, vec3 up){
      vec3 dx = dFdx(vWorld), dy = dFdy(vWorld), a = cross(dy, n), b = cross(n, dx); vec2 s = dFdx(uv), t = dFdy(uv);
      vec3 across = a*s.x + b*t.x, down = a*s.y + b*t.y;
      float size = max(dot(across, across), dot(down, down));
      return size == 0. ? n : normalize((across*up.x + down*up.y)*inversesqrt(size)*sign(dot(dx, a))*(gl_FrontFacing ? 1. : -1.) + n*up.z);
    }`);
  // 没带切线的模型，three 已经把竖直方向翻过来了；带切线的没翻，这里补上
  const lean = from.normalScale ? [from.normalScale.x, from.normalScale.y * (geometry.hasAttribute('tangent') ? -1 : 1)] : [1, 1];
  const painted = geometry.hasAttribute('color');
  const surface = `
    alpha = ${number(from.opacity, 1)};
    ${paint ? `{ vec4 texel = ${paint.texel}; albedo *= texel.rgb; alpha *= texel.a; }` : ''}
    ${painted ? 'albedo *= vPaint.rgb; alpha *= vPaint.a;' : ''}
    ${from.alphaTest ? `if (alpha < ${number(from.alphaTest, 0.5)}) discard;` : ''}
    ${rough ? `rough *= ${rough.texel}.g;` : ''}
    ${metal ? `metal *= ${metal.texel}.b;` : ''}
    ${open ? `open = mix(1., ${open.texel}.r, ${number(from.aoMapIntensity, 1)});` : ''}
    ${bumps ? `n = relief(n, ${bumps.uv}, (${bumps.texel}.xyz*2. - 1.)*vec3(${number(lean[0], 1)}, ${number(lean[1], 1)}, 1.));` : ''}
    ${from.clearcoat ? `rough = mix(rough, ${number(from.clearcoatRoughness, 0)}${coatRough ? `*${coatRough.texel}.g` : ''}, ${number(from.clearcoat, 1)}${coat ? `*${coat.texel}.r` : ''});` : ''}
    rough = min(rough + .5*length(max(abs(dFdx(n)), abs(dFdy(n)))), 1.);   // 一个像素里朝向变得太快，就糊一点，细条的反光才不会断成虚线
    ${clear ? `alpha *= 1. - ${number(clear, 0)}*(.4 + .5*dot(albedo, vec3(.3, .5, .2))); albedo *= ${number(1 - clear * 0.94, 1)}; metal = 0.;` : ''}
    glow += uEmit${light ? `*${light.texel}.rgb` : ''};
    ${glass ? '' : 'alpha = 1.;'}`;
  return {
    color: (from.color?.toArray() ?? [1, 1, 1]) as V3, roughness: from.roughness ?? 1, metal: from.metalness ?? 0,
    surface, declare: declare.join('\n'), uniforms, maps, glass, painted, thin: from.side === three.DoubleSide,
  };
}

export function createModel(stage: Stage, input: Partial<Omit<Matter, 'geometry'>> & {
  model: Model | undefined;
  /** 做成多高，或多长（左右和前后里长的那边），单位和世界一样。都不写就用文件里的大小 */
  height?: number;
  length?: number;
}) {
  const {three} = stage;
  if (!input.model) throw new Error(`createModel 没拿到模型。world.models 里要写上文件名，再用去掉扩展名的名字取；现在能取的有：${Object.keys(stage.models).join('、') || '一个都没有'}。`);
  const {scene: original, clips} = input.model;

  // 每次都复制一份，同一个模型才能摆好几个、各演各的。uuid 也照抄，没起名字的节点靠它对上动画
  const scene = original.clone(true);
  const twins = new Map<THREE.Object3D, THREE.Object3D>();
  const pair = (from: THREE.Object3D, to: THREE.Object3D) => {
    to.uuid = from.uuid;
    twins.set(from, to);
    from.children.forEach((child, i) => pair(child, to.children[i]!));
  };
  pair(original, scene);
  const meshes: THREE.Mesh<THREE.BufferGeometry, THREE.Material>[] = [];
  const rubbish: {dispose(): void}[] = [];
  scene.traverse(object => {
    if (!(object as THREE.Mesh).isMesh) return;
    meshes.push(object as (typeof meshes)[number]);
    const skinned = object as THREE.SkinnedMesh;
    if (!skinned.isSkinnedMesh) return;
    const {bones, boneInverses} = skinned.skeleton;
    skinned.bind(new three.Skeleton(bones.map(bone => twins.get(bone) as THREE.Bone), boneInverses), skinned.bindMatrix);
    rubbish.push(skinned.skeleton);
  });

  // 量出真实的大小，缩放、居中、落地
  const [group, fit] = [new three.Group(), new three.Group()];
  group.add(fit.add(scene));
  group.updateMatrixWorld(true);
  const box = new three.Box3().setFromObject(scene, true);
  const [size, middle] = [box.getSize(new three.Vector3()), box.getCenter(new three.Vector3())];
  const scale = input.height ? input.height / size.y : input.length ? input.length / Math.max(size.x, size.z) : 1;
  fit.scale.setScalar(scale);
  fit.position.set(-middle.x, -box.min.y, -middle.z).multiplyScalar(scale);
  group.updateMatrixWorld(true);

  const parts = meshes.map(mesh => {
    const {geometry} = mesh;
    if (!geometry.hasAttribute('normal')) geometry.computeVertexNormals();
    const own = translate(three, mesh.material, geometry);
    const covered = input.color !== undefined; // 给了颜色，就是整个换一种材质
    const inner = new three.Matrix4().copy(mesh.matrixWorld);
    const {skeleton, bindMatrix, bindMatrixInverse} = mesh as unknown as THREE.SkinnedMesh;
    if (skeleton) inner.multiply(bindMatrixInverse).multiply(skeleton.bones[0]!.matrixWorld).multiply(skeleton.boneInverses[0]!).multiply(bindMatrix);
    const glass = own.glass && !covered;
    const {material, depth, uniforms} = createMatter(stage, {
      ...(covered ? {} : own), ...input, color: input.color ?? own.color, geometry, glass,
      thin: input.thin ?? own.thin,
      surface: `${covered ? '' : own.surface}\n${input.surface ?? ''}`,
      declare: `${covered ? '' : own.declare}\n${input.declare ?? ''}`,
      uniforms: {uInner: {value: inner}, ...(covered ? {} : own.uniforms), ...input.uniforms},
      model: {USE_MODEL: '', ...(own.painted ? {USE_PAINT: ''} : {})},
    });
    mesh.material = material;
    mesh.frustumCulled = false;
    if (!glass) mesh.userData.depth = depth;
    rubbish.push(geometry, material, depth, ...own.maps);
    return {mesh, uniforms};
  });

  const mixer = new three.AnimationMixer(scene);
  let playing: THREE.AnimationAction | undefined;
  return {
    /** 放进 objects，摆放也用它 */
    group,
    /** 每块网格一份，交给 createShadow 和 cover */
    parts,
    /** 放好以后的宽、高、深，定机位时用 */
    size: size.multiplyScalar(scale).toArray() as V3,
    /** 自带的动画：t 是从第几秒开始演到现在。默认循环，once 是演一遍停在最后。名字不写就是第一段 */
    play(t: number, name?: string, once = false) {
      const clip = name === undefined ? clips[0] : clips.find(one => one.name === name);
      if (!clip) throw new Error(`这个模型里没有动画${name ? `「${name}」` : ''}。它带的有：${clips.map(one => one.name).join('、') || '一段都没有'}。`);
      if (playing?.getClip() !== clip) {
        mixer.stopAllAction();
        playing = mixer.clipAction(clip).play();
      }
      // 直接指定演到哪，不靠累加，拖动进度和分段渲染才会一样
      playing!.time = once ? clamp01(t / clip.duration) * clip.duration : ((t % clip.duration) + clip.duration) % clip.duration;
      mixer.update(0);
    },
    dispose() {
      mixer.stopAllAction();
      for (const one of rubbish) one.dispose();
    },
  };
}
export type PlacedModel = ReturnType<typeof createModel>;
