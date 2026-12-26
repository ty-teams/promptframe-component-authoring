# __DISPLAY_NAME__

一个自带镜头、光、成像和声音的整片工程，现在放的都是占位。

**这一页就够写出第一版，不用读 `src/stage/` 的源码。** 只改 `src/film/` 的 `story.ts` 和 `index.ts`。

## 先定样子

没有特别指定时，做真三维，至少让画面有前后几层。用户要平面，或题材本身是平面的（文件、界面、要细看的数据），再做平面，并说明理由。

先想三种拍法，挑最让人记得住的。在 `story.ts` 开头写下：主角是什么；观众该看见什么关系，怎么用远近、遮挡和光演出来；镜头为什么这样走；哪里快、哪里停。

主角最好能一直动，讲原理时也让它接着动，别停下来放一块讲解牌。

给平台字幕留出位置。它落在固定的一条里，从上往下数：竖屏在四分之三到五分之四处，横屏和方形在五分之四到九成处。正在讲的那样东西、画面自带的字，都别停在那一条；竖屏更往下还会被手机上的按钮盖住。

## 三条规矩

- **每一帧只由时间决定**。不记上一帧，不用 `Date.now()`、`Math.random()`；随机用 `seededRandom(seed)`，在 `build` 里取好。
- **字要来得及读**。镜头和东西停稳了再让人读，长一点的句子至少留 3 秒。
- **内容要真**。史实和数据写明出处，示例数据在画面里写明。图形大小要和数字对得上。

## 写法

`story.ts`。时刻都写成「哪一段、走到几分之几」，改了秒数会一起顺延：

```ts
export const story: Story = {
  title: '片名', description: '一句话',
  beats: [{id: 'in', seconds: 3, label: '看见主角'}, {id: 'stay', seconds: 4, label: '停下来读'}],
  words: {title: '标题'},
  narration: [{beat: 'in', offset: 0.3, seconds: 2, text: '第一句旁白。'}],   // 都是秒。seconds 填录音真实长度，前一句录音放完就能接下一句
  sound: {
    layers: [{kind: 'air', from: ['in', 0], to: ['stay', 1], gain: 0.5}],
    hits: [{kind: 'thud', at: ['stay', 0], gain: 0.6}],
    sprinkles: [], pads: [{from: ['in', 0], to: ['stay', 1], notes: [110, 165], gain: 0.5}],
  },
};
```

`index.ts`。没标“必填”的都可以不写，写着的数就是默认值：

```ts
const HERO: V3 = [0, 0.5, 0];
const camera: CameraKey[] = [   // 相对主角写。两行之间平滑走过，两行一样就是停住。fov 是竖直视角
  {beat: 'in', at: 0, eye: [-3, 1, 8], look: [0, 0, 0], fov: 34},
  {beat: 'stay', at: 0, eye: [0, 0.6, 5], look: [0, 0.2, 0], fov: 34},
];
// sunAt(高度角, 方位角)，方位角 0 在正前方 -z，往右为正
const light: Light = {sun: sunAt(30, -60), sunColor: [5, 4, 3], zenith: [0.03, 0.03, 0.04], horizon: [0.2, 0.2, 0.2], glow: [0.5, 0.4, 0.3], fog: 0.02};
const air = {haze: 0.03, veil: 0, disc: 0, stars: 0};   // 远处变灰、薄云、日轮、星星

export const world: World = {
  story, air,
  look: cinema({grade: {...studio, bloom: 0.07}, air}),
  createPath: timeline => ({
    timeline, lightAt: () => light, subjectAt: () => HERO,
    cameraAt: follow(timeline, createRig(timeline, camera), () => HERO),
  }),
  build(stage) {   // 这里拿不到时间线，时刻都在 update 里取
    const {three, noise, air, words} = stage;
    const sky = createSky(three, noise, air);                    // 不放它，背景是黑的
    const floor = createFloor(stage, {color: [0.07, 0.07, 0.07] /* 必填 */, wet: 0.5, rough: 0.4, height: 0});
    const box = createSolids(stage, {
      geometry: new three.BoxGeometry(1, 1, 1), color: hex('#8a5a3c'),   // 这两项必填
      count: 1, roughness: 0.6, metal: 0, thin: false,           // 纸、叶子这类薄片 thin 要 true
      surface: 'vec4 g = noiseOn(vWorld*.4, n); albedo *= .6 + .8*g.r; n = bumped(n, vWorld*.4, .02);',
    });
    const shadow = createShadow(stage, [box], {center: [0, 0, 0], reach: 9, size: 1536});   // 前两项必填，reach 是从中心往四周多远
    shadow.cover(floor, box);                                    // 谁接影子
    const page = createPage(three);                              // 贴在画面上的版面，横屏按 1280×720 像素写
    const title = page.add(createText(three, {
      text: words.title ?? '', size: 64, color: hex('#ffffff'),  // 这三项必填
      weight: 400, family: 'sans', align: 'left', spacing: 0, lineHeight: 1.25, sharp: 2,   // 还有 serif；fit: 最宽多少
    }), 84, 620);                                                // 左端 x、基线 y
    const parts = [sky, floor, box, shadow, page];
    return {
      objects: [shadow.mesh, sky.mesh, floor.mesh, box.mesh, page.group],
      update(path, t) {
        const on = path.timeline.when('stay', 0.2);              // 这一刻是第几秒
        box.place(0, HERO, [1, 1, 1], [0, t * 0.3, 0]);          // 第几个、位置、大小、转角。不动的在 build 里摆一次就行
        box.commit();
        shadow.refresh();
        page.follow(path.cameraAt(t));                           // 漏了，字就不在画面里
        title.show(ease(on, on + 0.6, t));                       // 透明度，从 on 起 0.6 秒内 0 变 1；title.wipe(0~1) 从左往右露
      },
      resize: floor.setSize,                                     // 漏了，倒影会糊
      dispose() { for (const part of parts) part.dispose(); },
    };
  },
};
```

引用在 `../stage/` 下：cinema（`cinema studio`）、floor、flow（`createFlow trace`）、hand（`createHand createReach createCarry`）、maths（`ease hex mix mix3 V3`）、page、sky、solids（`createSolids createShadow`）、text、timeline（`createRig follow sunAt createShots createDaylight`）、types（`Story World Light CameraKey`，用 `import type`）。

换别的做法：

- **硬切**：`cameraAt: createShots(timeline, [{beat, at, from: {eye, look, fov}, to}])`，坐标是世界坐标，不写 `to` 就锁死。先推近再硬切：`t => t < timeline.when('b', 0) ? push(t) : {eye, look, up: [0, 1, 0], fov, shot: 1}`，`push` 是上面的 `follow(…)`，`shot` 换数就是硬切。
- **光会变**：`lightAt: createDaylight(timeline, keys, 方位角)`，每行 `{beat, at}` 加 `light` 那些项，`sun` 只写高度角。
- **逐个亮起**：`createSolids` 加 `pick: i => [i, 0, 0, 0], declare: 'uniform float uLit;', uniforms: {uLit: {value: 0}}`，surface 写 `glow += vec3(1., .6, .2)*clamp(uLit - vPick.x, 0., 1.);`，update 里把 `box.uniforms.uLit.value` 从 0 加到个数。
- **平面版面**：`look: plain()`（文件 plain），颜色原样显示。底色：`const back = createPage(three, {behind: true})`，`back.block(颜色, 0, 0, 1280, 720)`，也要 `follow`。
- **成像**：`grade` 还能改 `exposure: 1, vignette: .16, rays: 0, tone: .3`，后几项越大越浓。
- **调色跟着剧情变**：`grade: (t, path) => mixGrade(night, day, ease(4, 6, t))`。`bloomFrom: 1.3` 只让亮处发光（这时 `bloom` 用 .3 到 .7），`contrast: 1.15` 拉开反差，`shadows`、`highlights` 各乘一个颜色。这四项不写就是原来的样子。
- **机身倾斜**：机位表加 `roll: 5`，单位度，往右压。
- **跨很多倍的镜头**：一口气从桌面拉到星球，或者一层套一层往里钻。普通机位走不了，近处一闪而过，远处拖不动。用 `zoom.ts`，三步：机位表交给 `createLogRig(timeline, camera)`，往里钻用 `createNest`；`createPath` 里写 `cameraAt: rig.cameraAt`；东西装进一个 Group，`update` 里 `rig.place(t, 组)`。动手前看 `samples/zoom/README.md`，不用读样例全文。
- **倒影**只有地面和水面有，`wet` 越大越清楚。要桌面有倒影，就拿地面当桌面，用 `discard` 裁边。
- **水面**：`createWater` 代替 floor，照 `samples/water` 写。
- **光点**：`createPoints(stage, {count, color, size, place: (i, random) => ({from, to})})`，`.points` 放进返回值的 `front`，每帧 `.update({travel, alpha, height})`，height 是 update 的第三个参数。
- **沿着一条路走的东西**：光线、电流、气流、水流。讲“什么从哪儿到哪儿”就用它，别自己拼管子。`createFlow(stage, {kind: 'beads', paths: [[起点, 中间点, 终点]], color, width: .02})`，`kind` 有三种：`light` 一整条亮线，`beads` 一粒粒往前跑，`wisp` 一束断断续续的细丝。`.mesh` 放进 `objects`，每帧 `.update({reach, height})`，`reach` 从 0 到 1 就是从头长到尾。亮的背景上加 `solid: 1`。镜头跟着它走最好看，看 `samples/flow.ts`。
- **字印在东西上**：不进 page，直接摆 `title.mesh`，用 `title.mesh.scale.setScalar(.01)` 缩小。
- **`surface`** 是 GLSL，小数写成 `1.`，`discard` 是裁掉；本地构建和校验不编译它，写错要到看图或正式构建才报。变量名别用 GLSL 保留字，常撞上的有 `cast filter input output sample half common active using template`。
  - 实体能改 `vec3 albedo glow n`、`float rough metal`，能读 `vWorld vLocal vSize vPick`。`noiseOn(坐标, n)` 返回四层 0~1 的噪声，r 最粗、b 最细；`bumped` 末项是起伏多高，光滑的金属给 .002。
  - 会缩放的 Group 里，花纹改用 `homeNoise(4.)`、`homeBump(n, 4., .02)` 和 `vHome`，`vSize` 要除以 `vUnit`，否则花纹会在东西表面滑动。
  - 自己画的格子、条纹、灯点，远了会闪：条纹用 `stripe(x, 宽)`，其余用 `mix(平均色, 花纹, fadeDetail(p))`，`p` 一格等于 1、取小数之前的。
  - 地面写在 `createFloor` 的 `surface` 里，能改 `vec3 albedo glow`、`float wet rough`，能读 `vec2 p`（即 `vWorld.xz`）和噪声 `vec4 grain fine`，没有 `noiseOn`。`uTime` 是第几秒。
- 没有 three 的灯，`MeshStandardMaterial` 会全黑；`.glb` 模型用 `createModel` 放进来就正常。颜色是线性值。

声音默认要有：先铺底噪或长音，再给关键动作配短声；用户要静音才不交。layers：wind stream waves rumble hum rain air；hits：splash drop thud chime click whoosh knock slide drum paper pluck tine（后两个是弦和八音盒钢片，用 `note` 写音高）；sprinkles（多一项 `perSecond`）：sparkle bubbles ticks。

## 照片和视频

观众得认出“就是它”的东西用实拍：真实的地方、人、物件、手稿。纹理、天气、气氛照旧用代码画。别把照片整张立起来当幻灯片，让它变成世界的一部分：印在墙上、地上、器物上，吃同样的光和影子，先让镜头贴着一个局部，再退到看出全貌。

文件放进 `public/` 根目录（单个不超过 50MB），文件名去掉扩展名就是它的名字（小写字母开头，只用小写字母、数字、`_`、`-`，大小写要一致）。在世界里列出文件名，`build` 里当贴图用：

```ts
export const world: World = {story, pictures: ['wall.jpg'], /* … */};
// build(stage) 里
createSolids(stage, {geometry: new three.BoxGeometry(1, 1, 1), color: hex('#ffffff'),
  uniforms: {uWall: {value: stage.pictures.wall}}, declare: 'uniform sampler2D uWall;',
  surface: 'albedo = texture2D(uWall, vLocal.xy + .5).rgb;'});
```

图片编译后直接能用，不用上传，也不用绑定；作品另外绑了素材的，以绑的为准。HDR、字体在平台上是同一条规矩，起步工程没接读取，要用时在 `spatial.ts` 里读（`assets.texture(名字, 'environment')`、`assets.font`），槽名写进 `manifest.json` 的 `spatialEntry.assets`，本地看图的 `localHost.ts` 也要照着补。

视频写 `clips: ['rain.mp4']`，取 `stage.clips.rain`，从片子开头跟着时间播，播完停在最后一帧。只有视频要上传成素材再绑：跑 `plan.mjs` 时加 `--clip rain=<素材地址>`。封面和构建检查时拿不到素材会是灰色占位，别按图的像素尺寸写死布局。

## 三维模型

观众一眼认得、曲面又复杂的东西，用现成的 `.glb`：车、家具、乐器、动物、雕像。形状简单的（盒子、瓶罐、书、楼、图表），以及要变形、要剖开、要成百上千个的，还是用代码捏，更小也更好改。

文件放 `public/`，名字规矩和图片一样，编译后直接能用：

```ts
export const world: World = {story, models: ['car.glb'], /* … */};
// build(stage) 里，引用在 ../stage/model
const car = createModel(stage, {model: stage.models.car, height: 1.4});   // 或写 length: 4。自己量大小、居中、脚底落在 y = 0
car.group.position.set(2, 0, 0);                                          // 移动、转动都用它。正面朝 +z
const shadow = createShadow(stage, [box, ...car.parts], {center: [0, 0, 0], reach: 6});
shadow.cover(floor, box, ...car.parts);
// objects 里放 car.group，dispose 里 car.dispose()。模型自带动画的，update 里每帧 car.play(t, 'Run')
```

它用自己的贴图，吃这个世界的光、雾、影子和倒影。想换质感就整个盖掉：`createModel(stage, {model, height, ...clay()})`。漆面和电镀要照见东西才好看，灯怎么摆看 `samples/toycar`。

- **去哪找**：Poly Haven 全站 CC0；Quaternius 是 CC0 或它自己的 QAL，都能商用、不用署名；Khronos 的 glTF-Sample-Assets 每个模型许可不同，看它目录里的 `LICENSE.md`。下载时就把网址、作者、许可记进工程的说明里，CC BY 的要在片尾或简介署名。没写许可的，别用。
- **多大合适**：一个 1 到 3 MB、十万个三角面以内，贴到跟前拍也够。整个工程连 `public/` 超过 16 MB，实时预览和 `promptframe shot` 就用不了。
- **太大就瘦身**，贴图缩到 1024 最见效：

  ```bash
  npx @gltf-transform/cli optimize in.glb public/car.glb --compress false --simplify false --texture-compress webp --texture-size 1024
  ```

  `--compress false` 不能省，平台不收 Draco、Meshopt、KTX2 压缩过的模型。要单独转车轮之类的零件，再加 `--join false --flatten false`，不然零件会并成一块。发亮的东西别随便减面，表面朝向一乱，倒影就碎成折线。

## 手

拿、递、换、修、开、晃、按，这些事是人做的，就让一只手来做，别让盒盖自己掀、杯子自己飞。手做完就退出画面，不用一直在。水自己流、齿轮自己转，这类本来就没有人的，不用加手。

`createHand` 是一只黏土捏的手，带一截袖子，从画外伸进来。写一张动作表，和机位表一个写法：

```ts
// 引用在 ../stage/hand：createCarry createHand createReach，类型 Grasp。片子写成 World<Path & {reach(t: number): Grasp}>
const way = {fingers: [-0.93, 0, -0.36] as V3, palm: [-0.36, 0, 0.93] as V3};   // 手指朝哪、掌心朝哪。这是从右边伸来，虎口朝上
// createPath 里，做好的 reach 一起放进返回值
const reach = createReach(timeline, [
  {beat: 'in', at: 0, to: [3.5, 1, 0.9], ...way, shape: 'loose'},
  {beat: 'in', at: 0.6, to: [0.8, 0.4, 0.15], ...way, shape: 'grip', curl: -60},    // 先张开：curl 是每个关节再弯几度，负数是松开
  {beat: 'in', at: 0.9, to: [0.05, 0.3, -0.1], ...way, shape: 'grip', curl: -60},   // 往手背那边让开一点，套上去才不穿过杯子
  {beat: 'stay', at: 0, to: [0, 0.3, 0], ...way, shape: 'grip'},
  {beat: 'stay', at: 0.15, to: [0, 0.3, 0], ...way, shape: 'grip'},                 // 握紧，停一下再提
  {beat: 'stay', at: 0.5, to: [0, 0.9, 0], ...way, shape: 'grip'},
]);
// build 里。elbow 是胳膊从哪伸来，写到画外；grip 是要握的东西的半径
const hand = createHand(stage, {elbow: [5.6, 1.1, 2.4], grip: 0.2, skin: hex('#c98f68'), sleeve: hex('#2f4358')});
cup.mesh.matrixAutoUpdate = false;                                                  // 杯子交给 createCarry 摆，不用 place
// update 里。杯子原来放在 [0, 0, 0]，从这一秒起跟着手走。to 写成某一秒，就在那时松手，留在原地
hand.update(path.reach(t));
createCarry(three, [0, 0, 0], [{by: path.reach, from: path.timeline.when('stay', 0.15), to: Infinity}])(t, cup.mesh.matrix);
// objects 里放 hand.group，影子和 cover 里放 ...hand.parts，dispose 里 hand.dispose()
```

- **手势**五种：`open` 摊开、`loose` 放松、`pinch` 捏、`grip` 握、`point` 指。`to` 写手里那一点在哪：握着的东西的中心、捏住的那一点、食指尖、摊开时的掌心，手自己摆过去。
- **握**：杯子的轴要和 `fingers`、`palm` 都垂直。**捏**：两指往掌心那面伸，一前一后夹住；捏一张立着的卡片，就掌心朝下，`fingers` 正对卡片的面，`pinch` 写卡片多厚。
- 左手加 `side: 'left'`；`size` 是手腕到中指尖多长，默认 1，按旁边的东西定，成年人的手大约是马克杯的两倍高；指尖此刻在哪用 `hand.tips()`。
- **像人，不像机械臂**：先张开再握；握紧停一下才提；放下时往下沉一点再托稳；先松开、停一停，再抽手。照 `samples/handover.ts` 的两张表改最快。
- 手指不能一根一根单独动，弹琴、打字这类别用它。

## 竖屏

`story` 里写 `frame: 'portrait'`（方形是 `'square'`），跑一次 `plan.mjs`，重新构建。版面坐标随之变成 720×1280。机位要按竖画面重排：左右放不下的东西改成上下分层，主角放中间。

## 样片和转场

用来看水准和拆做法，不要照搬。改 `src/world.ts` 的路径就能看；没用到的不会打进组件。整片在 `samples/`：

- **`dew` 拍竖屏先看它**：57 秒跟着一颗水汽，从冰箱门边到清晨的叶子。`tale` 68 秒钻进三层世界再倒带回来。
- **`musicbox` 讲东西里面怎么工作先看它**：42 秒竖屏，掀开八音盒钻进去，骑在零件上看它怎么动，不拍剖面图。里面有咬合的齿轮和抛光金属可以直接拿走。
- 这三部各有一页 `README.md`，讲整片怎么想、怎么做。
- `flow` 13 秒，风吹动叶片，电顺着线跑进灯，光穿过三棱镜散成彩虹。讲因果、讲原理时看它怎么让镜头追着一样东西走，走到哪儿哪儿才亮。
- `toycar` 10 秒，一辆现成的模型车：贴着车灯起，绕到侧面，灯管从车头扫到车尾。用模型、拍漆面和金属时看它。
- `handover` 10 秒，一只手拿起杯子，递到另一只小手里。画面里有人在做事时看它。
- `water` 连续长镜头，有云和透镜；`cannae` 锁死镜头加硬切；`average` 有意做平面的例外；`zoom/nest` 穿过六个小世界，`zoom/pull` 从一盏灯拉到一百万倍以外。

**材质和打光**：纸、陶、木、漆、金属、石、绒、冰八种现成材质在 `../stage/surfaces`，写法 `createSolids(stage, {geometry, ...clay()})`。选哪种、影子软硬、怎么透光，动手前看 `samples/surfaces.md`；`samples/surfaces.ts` 是把它们摆在一起的 8 秒静物。

**对焦**：主角实、前后虚，画面立刻有镜头感。给 `cinema` 加一项，`distance` 是镜头到主角多远，`blur` 是虚多少（1 约等于微距，0 全清楚）；拉到全景时收小。字要从 `objects` 挪到 `front`（`front: [page.group]`），不然会跟着虚掉。会换焦点的做法看 `samples/dew/path.ts` 的 `focusAt`。

```ts
look: cinema({grade, air, extras: () => ({focus: (path, t) => {
  const {eye} = path.cameraAt(t);                                    // HERO 是主角的位置，会动就换成当时的位置
  return {distance: Math.hypot(eye[0] - HERO[0], eye[1] - HERO[1], eye[2] - HERO[2]), blur: 0.6};
}})}),
```

换场在 `samples/transitions/`，按题目挑：

- `screen.ts` 旧画面变成新场景里的一块屏：从一件事讲到它所在的世界。
- `focus.ts` 失焦成光斑再对上：情绪相连、地点无关的两处。
- `line.ts` 压成一线再打开：结束和重来、吵闹和安静。
- `gap.ts` 从缝隙穿过：从小看到大，从外面走进里面。

## 跑和看图

```bash
npm install && npm run build                                # 查类型并打包；会清空 dist/，之后要重跑下面两条
node --import ./tools/ts.mjs tools/plan.mjs                 # 不用装依赖，要 Node 22.18 以上
python3 sound/make_sound.py dist/cues.json dist/sound.wav
npx promptframe validate . && npx promptframe check .       # 实时看用 npx promptframe dev .
```

`plan.mjs` 会列出该看哪几帧。每一轮看四样，至少来回五轮：

1. 每段一帧：不看字，看得出讲的是什么吗？主角在画面里吗？
2. 硬切的前后两帧、交接的前中后：认得出在哪里吗？有没有跳？
3. 停下来那一帧：字清楚吗？字后面干净吗？
4. 整片缩成一张小图：像你写下的样子吗？先改最弱的一格。

常见的毛病：

- 发灰没层次：`zenith`、`horizon` 压暗，`sunColor` 加亮，`haze` 减小。
- 像塑料：`surface` 里加深浅和起伏。像浮着：给它影子。小东西成百上千时，每个不超过三百个三角面。

## 放进作品

1. 上传 `dist/sound.wav`；构建一次组件，把返回的 `componentRef` 存成 `ref.json`。
2. 再跑 `plan.mjs`，末尾加 `--component ref.json --audio <声音的地址>`，把 `dist/spec.json` 整个交给 `set_spec`。
3. **接下来反复改，不用再构建，`componentRef` 留着**。改完代码就在本机拍图看：

   ```bash
   npx promptframe shot . --frames 0,60,120 --url '<预览地址>'    # 地址用 studio_preview 的 shot_link 取，一小时内有效
   ```

   它用本机的 Chrome 或 Edge 在后台画，不用打开 Studio；画的是这个目录的最新源码，图存在 `.promptframe/shots/`。平台内置导演不用这条命令，照自己的工具说明看图。没拿到图，就别说看过效果。
4. 改到满意再构建一次，换上新的 `componentRef`；写过 `componentSource` 就去掉。
5. 最后按 `plan.mjs` 列出的场景绑定旁白，录音都从场景第 0 帧放起。用 `bind_timed_voiceover` 时照抄它给的 `tailPaddingSeconds`，不然场景长度会变，和画面对不上。整份重交 `spec.json` 会冲掉旁白和写过的 `componentSource`，要重新放。
6. 换了录音，就把真实长度填回 `narration[].seconds` 再跑一次。定稿时加 `--final`，按 1080p 写。

场景之间不写 `transition`。只改字或时长，改作品里组件的 `props.words`、`props.beats`，不用重新构建。
