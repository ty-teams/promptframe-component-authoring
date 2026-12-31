# __DISPLAY_NAME__

一个自带镜头、光、成像和声音的整片工程，现在放的都是占位。**这一页就够写出第一版，不用读 `src/stage/` 的源码。** 只改 `src/film/`：`index.ts` 是幕表，一行一幕，一幕一个文件。

先排幕，再写镜头。一幕是一个地方、一种拍法、一个不断开的长镜头。短片一幕八到十二秒，长片二三十秒，每三五秒有一样新东西；相邻两幕换一种拍法，前一幕的一样东西变成后一幕的一样东西。

## 先定样子

没有特别指定时，做真三维，至少让画面有前后几层。用户要平面，或题材本身是平面的（文件、界面、数据），再做平面，并说明理由。

主角最好一直动，讲原理时也别停下来放讲解牌。在每一幕的文件开头写下：主角是什么；观众该看见什么关系，怎么用远近、遮挡和光演出来；镜头为什么这样走；哪里快、哪里停。

给平台字幕留出位置。它落在固定的一条里，从上往下数：竖屏在四分之三到五分之四处，横屏和方形在五分之四到九成处。正在讲的那样东西、画面自带的字，都别停在那一条；竖屏更往下还会被手机上的按钮盖住。

## 三条规矩

- **每一帧只由时间决定**。不记上一帧，不用 `Date.now()`、`Math.random()`；随机用 `seededRandom(seed)`，在 `build` 里取好。
- **字要来得及读**。镜头和东西停稳了再让人读，长一点的句子至少留 3 秒。
- **内容要真**。史实和数据先核对，出处交片时告诉用户，不打在画面上；示例数据在画面里写明。图形大小要和数字对得上。

## 写法

`index.ts`，整部片怎么排：

```ts
export const world = createFilm({title: '片名', description: '一句话', voice, fonts: ['title.woff2'], scenes: [
  {scene: street},  // 跟拍
  {scene: room, enter: {through: pane}},  // 穿过一扇窗、一张图、一滴水。pane 写法同一条路的门，镜头自己冲过去
  {scene: sky, enter: {same: [{at: LAMP, size: 0.2}, {at: MOON, size: 60}]}},  // 灯就是月亮：一样大，别的都换掉
]});
```

`enter` 不写也接着走：镜头一路走过去，最快时化过去，前一幕收尾别停死。还能写 `'whip'` 甩、`'crash'` 撞、`{flip: 'left'}` 翻牌、`{slam: …}` 砸入、`{wash: 'left'}` 浪拍镜头、`{split: …}` 中间一条线推过去、`'into'` `'out'` 进出照片，`'cut'` 硬切。见 `scenes.ts`。

`room.ts`，一幕。时刻都写成「哪一段、走到几分之几」，改了秒数会一起顺延。没标“必填”的都可以不写：

```ts
const HERO: V3 = [0, 0.5, 0];
const camera: CameraKey[] = [  // 相对主角写，按主角一米大定，竖屏退远三成。贴着细处起，一口气拉远，斜着停稳再出字。hold 停几秒，land 几秒收稳，look、fov 不写照上一行
  {beat: 'in', at: 0, eye: [-1, 0.7, 0.2], look: [0, 0.15, 0], fov: 34, hold: 0.6},
  {beat: 'stay', at: 0, eye: [1.3, 0.9, 2.6], look: [0, -0.05, 0], hold: 1.6, land: 1.2},
  {beat: 'stay', at: 0.55, eye: [-2, 1.3, 2.1], hold: 1.4},
  {beat: 'stay', at: 1.1, eye: [-2.9, 0.8, 0.7]},  // 过了 1，收尾不停死
];
// sunAt(高度角, 方位角)，方位角 0 在正前方 -z，往右为正。太阳暖、影子里的光（shade）冷，才分得开
const light: Light = {sun: sunAt(42, -60), sunColor: [3, 2.7, 2.3], zenith: [1.05, 1.1, 1.15], horizon: [1.45, 1.4, 1.35], glow: [0.1, 0.08, 0.06], fog: 0, shade: [0.5, 0.5, 0.56]};
// 夜里：sunColor [1.2, 1.4, 2]，zenith [.006, .012, .03]，horizon [.02, .035, .07]，shade [.07, .09, .15]，grade 用 grades.night，字用白的

export const room: Scene = {
  beats: [{id: 'in', seconds: 3.4, label: '看见主角'}, {id: 'stay', seconds: 6.6, label: '停下来读'}],
  words: {title: '标题'},
  narration: [{beat: 'in', offset: 0.3, seconds: 2, text: '第一句旁白。'}],  // 都是秒。seconds 先估，配好音以后照录音走。前一句放完就能接下一句
  sound: {
    layers: [{kind: 'air', from: ['in', 0], to: ['stay', 1], gain: 0.5}],
    hits: [{kind: 'thud', at: ['stay', 0], gain: 0.6}],
    pads: [{from: ['in', 0], to: ['stay', 1], notes: [110, 165], gain: 0.5}],
  },
  grade: {...grades.day, exposure: 0.8}, air: {haze: 0.005, veil: 0, disc: 0, stars: 0},  // 调色见下；远处变灰、薄云、日轮、星星
  createPath: timeline => ({
    lightAt: () => light, subjectAt: () => HERO,
    cameraAt: follow(timeline, createRig(timeline, camera), () => HERO),
  }),
  build(stage) {  // 这里拿不到时间线，时刻都在 update 里取
    const {three, noise, air, words} = stage;
    const sky = createSky(three, noise, air);  // 不放它，背景是黑的
    const floor = createFloor(stage, {color: [0.62, 0.59, 0.54] /* 必填 */, wet: 0.12, rough: 0.4, height: 0});  // 夜里 [.07, .07, .07]，wet .5
    const shop = createWorkshop(stage, {size: 1});  // 屋子、墙、桌椅、机器都用它拼，一块一行。size 是整件多大
    shop.box([1, 1, 1], skins.wood(), {at: [0, 0, 0]});  // 料还有 paint iron steel brass copper concrete cloth plain，括号里写颜色
    const box = shop.build();  // 不动的全拼在一件里，会动的各拼一件
    const shadow = createShadow(stage, [box], {center: [0, 0, 0], reach: 9, size: 1536});  // 前两项必填，reach 是从中心往四周多远
    shadow.cover(floor, box);  // 谁接影子
    const page = createPage(three);  // 版面，调完色才盖上去，颜色写多少是多少。横屏按 1280×720 像素写
    const title = page.add(createText(three, {
      text: words.title ?? '', color: hex('#111111'),  // 必填。字号不写是标题；整屏一个年份写 size: 'big'，小注 'small'，或写数字
      family: 'title',  // 自带的特粗宋体，换文件就换字。不写是黑体，还有 serif，粗细写 weight
      align: 'left', spacing: 0, lineHeight: 1.25, sharp: 2, fit: page.width - 168,  // fit 最宽多少，长了自动缩
    }), 84, page.height * 0.16);  // 左端 x、基线 y
    const parts = [sky, floor, box, shadow, page];
    return {
      objects: [shadow.mesh, sky.mesh, floor.mesh, box.mesh, page.group],
      update(path, t) {
        const on = path.timeline.when('stay', 0.05);  // 第几秒
        box.place(0, HERO, [1, 1, 1], [0, -t * 0.05, 0]);  // 第几个、位置、大小、转角。不动的在 build 里摆一次
        box.commit();
        shadow.refresh();
        page.follow(path.cameraAt(t));  // 漏了就没有字
        title.rise((t - on) / 1.6);  // 1.6 秒里逐字升起来。还有 melt 由虚变实、show 透明度、wipe 从左往右露
      },
      resize: floor.setSize,  // 漏了，倒影会糊
      dispose() { for (const part of parts) part.dispose(); },
    };
  },
};
```

引用在 `../stage/` 下，后面提到的 `xxx.ts` 也在那里，写法都在开头；没写文件的，`createSea` 就在 `sea.ts`：cinema（`studio grades mixGrade`）、floor、flow（`createFlow trace`）、maths（`ease hex mix mix3 V3`）、page、scenes（`createFilm`，类型 `Scene`）、sky、solids（`createSolids createShadow`）、text、timeline（`createRig follow sunAt createShots createDaylight hourLight`）、types（`Light CameraKey`，用 `import type`）、workshop（`createWorkshop skins`）。

换别的做法：

- **一幕里去几个地方**：走一条路，一个镜头到底。穿过一扇门到下一处，门可以是窗、图、水滴：
  `createRoad(timeline, [{in: 'room', stops: [{beat, at, eye, look, fov, hold: 5}]}, {by: 门}, {in: 'sky', stops}])`
  - 走 2 到 6 秒，停下来再说要紧话。停的是镜头，不是画面：主角接着动，字这时候出。
  - 门选画面里本来就有、和下一处有关系的东西，差几千倍也行。云、雾、黑写 `mist`，撕口写 `drawn`。
- **镜头表**：`cameraAt: createShots(timeline, [{beat, at, from: {eye, look, fov}, to}])`，世界坐标，不写 `to` 就锁死，加 `hold: 2` 是早两秒走到停住。这里不写 `enter` 是硬切，写了就接着换，词和幕表的一样；`{by: 'match', was: 0.4, now: 60}` 前后两样东西接在同一处，写各自的半径。能调的见 `enter.ts`，整段的照 `samples/transitions/`。
- **一幕里换布景**：每个布景写成 `stage => ({objects, update, dispose})`，用 `createSets` 装起来，`show(名字)` 换景。
- **拼东西**：`createWorkshop` 有圆角盒、车件、弯管、放样、带洞的板，一把椅子拼好 `build({count: 8})` 摆八把。近看再加铆钉、螺栓、板缝，磨损自带；车件加 `open` 就是剖开。看 `samples/compressor.ts`。
- **第一视角**：`cameraAt: createEyes(timeline, {body, gaze, breath, steps, hits})`，身体走到哪、眼睛看什么分两张表写，身体再颠，眼睛也钉得住；呼吸、脚步、碰撞不写就不抖。照 `samples/hallway.ts` 改。
- **光会变**：`lightAt: createDaylight(timeline, keys, 方位角)`，每行 `{beat, at}` 加 `light` 那些项，`sun` 只写高度角。`lightAt` 的返回值里加 `air: {haze: 1/800}`，雾就能起能散。
- **灯**（桌面、书房、夜里的戏）：`createPath` 里写 `lampsAt: t => [{at, aim, color, power, size, beam}]`，最多四盏，近亮远暗，影子和倒影自动有。不写 `aim` 就四面都照：马灯、篝火。见 `lamps.ts`、`samples/desk`。
- **逐个亮起**：`createSolids` 加 `pick: i => [i, 0, 0, 0], declare: 'uniform float uLit;', uniforms: {uLit: {value: 0}}`，surface 写 `glow += vec3(1., .6, .2)*clamp(uLit - vPick.x, 0., 1.);`，update 里把 `box.uniforms.uLit.value` 从 0 加到个数。
- **草、树**：`createGrass`，`createTrees`（`leaf` 0 到 1：枯枝到满叶），同一个 `wind` 一起动，灯下都投影子。照 `samples/meadow`、`samples/thaw` 改。
- **成片的灯、大山、天亮**：`createLights`；`createMountains`，`dawn(几度)` 让明暗线从山尖爬到谷底。照 `samples/pass` 改。
- **一个接一个**（骨牌、一年年翻的产量）：`chain.ts` 里 `createChain` 排好每一下在第几秒，`chainSound` 照它配声音，越大越沉，`createChase` 跟着越来越大的那个拍。样子看 `samples/transitions/relay.ts`。
- **一年一格、一天一格**（日历、账本、棋盘）：`cells.ts` 的 `createCells` 是一张印满格子的纸，每格照自己的数长大，纸卷成一圈圈，镜头走进哪格，哪格就是下一幕。照 `samples/years` 改。
- **平面版面**：幕表里写 `look: plain()`（文件 plain），颜色原样显示。底色：`const back = createPage(three, {behind: true})`，`back.block(颜色, 0, 0, 1280, 720)`，也要 `follow`。
- **调色**照光挑：`studio` 棚拍、`grades.day` 晒着的东西、`open` 开阔天地、`sea` 阴天海雾、`night` 灯火、`room` 屋里、`paper` 占满画面的纸。光会变写 `t => mixGrade(grades.night, grades.day, ease(4, 6, t))`。不好看先改光，别急着加 `contrast`。
- **树影、窗影**：光里加 `gobo: {by: 'leaves', size: .3}` 或 `{by: 'window', size: 1}`，画外不用真有。
- **晴天**：`shade` 换成 `[.34, .48, .8]`，`air` 加 `clouds: .6` 有云。
- **机身倾斜**：机位加 `roll: 5` 往右压 5 度。
- **跨很多倍的镜头**：从桌面拉到星球，用 `zoom.ts` 的 `createLogRig(timeline, camera)`，动手前看 `samples/zoom/README.md`。
- **倒影**只有地面和水面有，`wet` 越大越清楚。要桌面有，拿地面当桌面，`discard` 裁边。
- **水面**：湖、河、要看清倒影的水，用 `createWater` 代替 floor，照 `samples/water` 写。开阔的海用 `createSea`，从浪尖到高空是同一片，船坐在浪上，身后拖航迹，加 `spray: true` 船头翻白浪、甩水花；云接 `createBillow` 的 `layer`，光只写几点钟 `hourLight(17.5, 60)`。照 `samples/harbor.ts` 改。
- **云、烟、火**：能钻过去的云层、被风吹弯的烟柱、亮一下再变黑的火球，用 `createBillow`，光跟着 `lightAt` 走。写成这一幕的 `volume: stage => createBillow(…)`，看 `samples/summit.ts`。落地喷的灰、脚边的淡烟、光里的浮尘用 `createDust`。
- **光点**：字散成光、尘埃聚成零件，用 `createPoints`。
- **从头长到尾的线**：光线、电流、气流、水流、一段路程，从哪儿走到哪儿，用 `createFlow`。看 `samples/flow`。
- **字印在东西上**：不进 page，直接摆 `title.mesh`，`title.mesh.scale.setScalar(.01)` 缩小。
- **自己的形状和花纹**：`createSolids(stage, {geometry, color, count: 1, roughness: .6, metal: 0, thin: false, surface: 'vec4 g = ownNoise(.4); albedo *= .6 + .8*g.r; n = ownBump(n, .4, .02);'})`，前两项必填，纸、叶子这类薄片 thin 要 true。`surface` 是 GLSL，小数写成 `1.`，`discard` 是裁掉；每多一种写法就多编译一两秒，拍图、开预览都要等，几件只差颜色、亮度、大小的就共用同一段，差别放进 `pick`、`uniforms`；本地构建和校验不编译它，写错要到看图或正式构建才报。变量名别用 GLSL 保留字，常撞上的有 `cast filter input output sample half common active using template`。`pow` 的底数、`sqrt` 和 `normalize` 的输入可能为负或为零时先 `max` 一下，不然本机看着正常，真显卡上是黑白碎块。
  - 实体能改 `vec3 albedo glow n`、`float rough metal`，能读 `vWorld vLocal vSize vPick`。`ownNoise(多密)` 返回四层 0~1 的噪声，r 最粗、b 最细，粘在东西上，走、转、缩都不滑；好几块要连成一片用 `homeNoise`、`homeBump`。`ownBump` 末项是起伏多高，光滑的金属给 .002。
  - 自己画的格子、条纹、灯点，远了会闪：条纹用 `stripe(x, 宽)`，其余用 `mix(平均色, 花纹, fadeDetail(p))`，`p` 一格等于 1、取小数之前的。
  - 地面写在 `createFloor` 的 `surface` 里，能改 `vec3 albedo glow`、`float wet rough`，能读 `vec2 p`（即 `vWorld.xz`）和噪声 `vec4 grain fine`，没有 `ownNoise`。`uTime` 是第几秒。
- **材质和打光**：纸、陶、木、漆、石、绒、冰、织物、棉布、砖、金属的现成材质在 `surfaces.ts`，写法 `createSolids(stage, {geometry, ...clay()})`。旧船壳、集装箱用 `weathered`；不锈钢 `brushed({along: 'round'})`；旧金属加 `old`；鲸、象、鱼、短毛用 `hide.ts`。选法和打光看 `samples/surfaces.md`。
- 没有 three 的灯，`MeshStandardMaterial` 会全黑。颜色是线性值。

声音默认要有，用户要静音才不交：先铺底噪，再给动作配短声。先挑真录音，layers：breeze sea deep gurgle rapids engine pen room grass valley leaves（可写 `pitch`）boil sizzle sewing roll gallop march armour；hits：plunge breach skip swish breath coin clink clock hook glass tile book door stone slump surge tramp snort neigh pour chop dish cloth，乐器 pluck（竖琴）piano（钢琴）用 `note` 写音高。另有 layers：wind stream waves rumble hum rain air；hits：splash drop thud chime click whoosh knock slide drum paper fold smooth squeeze crease rip boom creak riser groan tine（见 `types.ts`；creak、riser 后接 slump、boom）。短声能写 `size`（多高，米）：门 2，楼 30；sprinkles（加 `perSecond`）：sparkle bubbles ticks rip。`spaces` 写何时在哪里（`under` 是水下），短声也能写。马队看 `cannae`。

## 跟着旁白的字走

配好旁白，用 `read_voiceover_words` 读整份，返回原样存成 `.promptframe/voice.json`（一次给不完就接着存 `voice-2.json`），再跑 `plan.mjs`。各句的长度从此照录音走，不用填回 `narration`。

写时刻的地方都能写成「第几句的哪个字」，句子从 1 数：声音表里 `at: [3, '碎了', -0.2]` 是念到「碎」之前 0.2 秒；机位、硬切、光、动作的表里写 `beat: 3, at: '碎了', later: -0.2`；`update` 里用 `timeline.when(3, '碎了')`。一句里的第二处写 `'碎了#2'`。配音之前先照字数估，换了录音自己跟着变。

现成的录音和配乐写进 `sound.recordings`：`{asset: 'asset-proxy://…', at: [3, '碎了'], gain: 0.6, onset: 0.2}` 让录音里第 0.2 秒的那一下正好落在字上；`{asset, from, to, gain}` 是一直铺着，念旁白时自己让开。`plan.mjs` 直接排进 `spec.json`。

## 照片和视频

图片只作点缀。要让观众认出真实的地方、人、物件或手稿，可以把照片印在墙上、纸上或器物上，让它跟着场景一起受光、被遮挡。主角、动作和空间用代码搭，别把整屏照片或拼图当作一页页幻灯片来放。

文件放进 `public/` 根目录（单个不超过 50MB），文件名去掉扩展名就是它的名字（小写字母开头，只用小写字母、数字、`_`、`-`）。在这一幕里列出文件名，`build` 里当贴图用：

```ts
export const room: Scene = {pictures: ['wall.jpg'], /* … */};
// build(stage) 里
createSolids(stage, {geometry: new three.BoxGeometry(1, 1, 1), color: hex('#ffffff'),
  uniforms: {uWall: {value: stage.pictures.wall}}, declare: 'uniform sampler2D uWall;',
  surface: 'albedo = texture2D(uWall, vLocal.xy + .5).rgb;'});
```

图片、字体编译后直接能用，不用上传和绑定；作品另外绑了的，以绑的为准。HDR 没接读取，要用时看 `src/spatial.ts` 开头。

视频写 `clips: ['rain.mp4']`，取 `stage.clips.rain`，从片子开头跟着时间播，播完停在最后一帧。只有视频要上传成素材再绑：跑 `plan.mjs` 时加 `--clip rain=<素材地址>`。封面和构建检查时拿不到素材会是灰色占位，别按图的像素尺寸写死布局。

## 三维模型

观众一眼认得、曲面又复杂的东西，用现成的 `.glb`：车、家具、乐器、动物、雕像。形状简单的（盒子、瓶罐、书、楼、图表），以及要变形、要剖开、要成百上千个的，还是用代码捏，更小也更好改。

`.glb` 放 `public/`，这一幕里写 `models: ['car.glb']`，`build` 里 `createModel(stage, {model: stage.models.car, height: 1.4})`，自动量大小、居中、落地，吃这个世界的光、影子和倒影。去哪找、太大怎么瘦身，见 `model.ts`。

## 手

拿、递、换、修、开、晃、按，这些事是人做的，就让一只手来做，别让盒盖自己掀、杯子自己飞。

`createHand` 是一只黏土捏的手，带一截袖子，从画外伸进来。动作写成一张表，和机位表一个写法。东西握住就跟着走，松开就留下。照 `samples/handover.ts` 的两张表改最快。

## 小人

人物要走动、做事、变表情，直接用现成的黏土小人。`createActing` 写一张动作表：看哪、手伸哪、拿什么、站坐、走到哪、什么心情，`createActor` 照着演；高矮、头身、发型、衣服（毛衣长裤、长裙、交领长袍）都能改。见 `actor.ts`，照 `samples/waiting.ts` 的两张表改最快。凑近拍手用 `createHand`。

不想要黏土味，动作表不动，人换成 `figure.ts` 里的：`person('uncle')` 是写实微缩，`person('uncle', {style: 'toy'})` 是三头身，青年男女、中年男、老人、小孩都有，衣服、发型可改，士兵、文员、医生、工人、农民写 `as`。满街的人用 `actor.ts` 的 `createCrowd`。

## 竖屏

幕表里写 `frame: 'portrait'`（方形是 `'square'`），跑一次 `plan.mjs`，重新构建。版面坐标随之变成 720×1280。机位要按竖画面重排：左右放不下的东西改成上下分层，主角放中间。

## 样片

想先看画面，翻一翻根目录的图册 `atlas/`，每行是一部样片的六个瞬间，比逐个读源码快：`1`、`2` 换画面，`3` 镜头怎么走，`4` 讲清一件东西，`5` 人和日常，`6` 光、天气、材质，`7` 竖屏，`8` 变速、翻身与会动的字。有合适的就拿来改，都不合适就自己想。

拆做法用，不照搬。都在 `samples/`，改 `src/world.ts` 的路径就能看；`extras` 那几项直接写在幕里：

- **`dew` 拍竖屏先看它**：57 秒跟着一颗水汽，从冰箱门边到清晨的叶子。`tale` 68 秒钻进三层世界再倒带回来。
- **`musicbox` 讲东西里面怎么工作先看它**：42 秒竖屏，钻进八音盒看零件。三部各有 `README.md`。
- `beacon` 两束光只偏一度。跟着它们冲过树林，绕到伞前，雨滴悬在半空。用 `stage/tempo.ts` 单独改变动作快慢，声音和旁白照常走。
- `transitions/puddle` 翻身穿过水洼，倒影变成从前的灯会。幕表里写 `enter: {through: POND, spin: 180}`，水纹写在门的 `ripples` 里。
- `homeward` “回家”两个字从车票换到翻牌、雾气、霓虹，最后碎成红纸再拼起来。适合让人记住一个词。
- `report` 光标拽起柱状图，纸倒下，楼还立着。用 `stage/letters.ts` 让字落地、反弹、投影。上面四部都有竖屏版，在路径后加 `/tall`，例如 `./samples/report/tall`。
- `toycar` 灯管扫过模型车。看金属。
- `downpour` 突然下雨。看人群。
- `freighter` 旧货轮，看锈和浪花。
- `longship` 长船遮过落日，帆透亮。看海和逆光。
- `dive` 水上飞机扎进峡湾，靠 `flight.ts`。
- `tower` 线冲出图表。
- `moonfold` 纸折到月亮。看亮、空、大字。
- `hem` 妈妈一年放一道裤脚。看日常，一根线带镜头。
- `dolphin` 穿过鱼群；`caisson` 停在水线上。都靠 `underwater.ts`。
- `atlas` 海图变实景，用 `chart.ts`。
- `cables` 电报线绕地球一圈，用 `globe.ts`。
- `starlings` 几万只鸟一起拐弯。成群的用 `swarm.ts`。
- `water` 长镜头，云和透镜；`cannae` 跟骑兵绕战场；`zoom/nest` 穿过六个世界，`zoom/pull` 从一盏灯拉远百万倍。

**对焦**：主角实、前后虚。给这一幕加一项，`distance` 是镜头到主角多远，`blur` 是虚多少（1 约等于微距，0 全清楚）；拉到全景时收小。换焦点看 `samples/dew/path.ts` 的 `focusAt`。

```ts
focus: (path, t) => {
  const {eye} = path.cameraAt(t);  // HERO 是主角这一刻的位置
  return {distance: Math.hypot(eye[0] - HERO[0], eye[1] - HERO[1], eye[2] - HERO[2]), blur: 0.6};
},
```

**镜头一路跟着主角跑**：主角会糊出重影，再加一项 `follow: (path, t) => ({at: 主角这一刻的位置, radius: 多大一团})`。

**纸**：折、卷、撕用 `paper.ts`；印在纸上的东西受风鼓成真的，用 `sheet.ts`，看 `liftoff`。

## 跑和看图

```bash
npm install && npm run build  # 查类型并打包
node --import ./tools/ts.mjs tools/plan.mjs  # Node 22.18 以上不用装依赖，旧一些的先 npm install
python3 sound/make_sound.py dist/cues.json dist/sound.wav
npx promptframe validate . && npx promptframe check .  # 实时看用 npx promptframe dev .
```

看图不用先构建：

```bash
npx promptframe shot .  # 每段一帧，拼成 .promptframe/shots/sheet.jpg，格子上写着段名和秒数
npx promptframe shot . --at in:0.1:0.9:4,stay:0.2  # 「in」从一成到九成取四帧，加上「stay」的两成处。--width 1280 看大图
```

要看的几帧尽量一次拍完。拍完会自动放一张小图到作品聊天区；不想放就加 `--no-chat`。`plan.mjs` 会列出该看哪几帧。每一轮看四样：

1. 每段一帧：不看字，看得出讲的是什么吗？主角在画面里吗？
2. 硬切的前后两帧、交接的前中后：认得出在哪里吗？有没有跳？
3. 停下来那一帧：字清楚吗？字后面干净吗？
4. 整片缩成一张小图：像你写下的样子吗？先改最弱的一格。

机位、光、快慢拿不准，用 `compare.ts` 把几版并排画进一帧，拍一张就能比；也能隔几拍一行往下排，或叠上字幕。

导出草稿以后跑 `node tools/checkup.mjs 草稿.mp4`（要有 ffmpeg），列出错了一两帧的画面、黑帧、忽明忽暗、不动的段落、硬切和无声的地方。有旁白时还会一句一行列出旁白比底声高多少。加 `--pace` 列出每个镜头多长、动多少、声音多大，加 `--phone 3.2,8` 把这几秒缩到手机那么大看字。

- `node tools/checkup.mjs 草稿.mp4 --sheet` 把画面、响度和旁白排在同一条时间轴上。黄线标出疑似硬切。有分句时间的旁白取自当前工程的 `dist/cues.json`。
- `node tools/checkup.mjs 新.mp4 --before 旧.mp4` 找出两版从哪里开始错开，列出对齐部分的画面和声音变化。画面有明显改动时，脚本在新片旁边保存对比图，上旧下新，黄框标出局部变化。细小或很淡的改动可能漏掉。

`plan.mjs` 还会把每帧顺着、倒着、打乱各算一遍，对不上就说出是哪一帧的哪个数；`build` 里的 `update` 它查不到，写的时候每帧从头赋值，别在上一帧的值上加减。

常见的毛病：

- 发灰没层次：`shade` 压暗（没写它就压 `zenith`、`horizon`），`sunColor` 加亮，`haze` 减小。
- 像塑料：`surface` 里加深浅和起伏；纸、布、石膏写 `gloss: 0`。像浮着：给它影子，`grade` 加 `crevice: [.2, .15, .13]`，晒着的缝也暗。小东西成百上千时，每个不超过三百个三角面。

## 放进作品

1. 上传 `dist/sound.wav`；构建一次组件，把返回的 `componentRef` 存成 `ref.json`。用命令行上传的，`npx promptframe status <构建号> --wait --json > ref.json` 会等到构建好，整份直接能用。
2. 再跑 `plan.mjs`，末尾加 `--component ref.json --audio <声音的地址>`，把 `dist/spec.json` 整个交给 `set_spec`，不用自己抄，怎么交看它的说明。
3. **接下来反复改，不用再构建，`componentRef` 留着**。改完代码照旧用 `npx promptframe shot .` 看。要连同作品里的字幕一起看，加 `--frames 0,60 --url '<预览地址>'`，地址用 `studio_preview` 的 `shot_link` 取，一小时内有效。平台内置导演不用这条命令，照自己的工具说明看图。没拿到图，就别说看过效果。
4. 改到满意再构建一次，换上新的 `componentRef`；写过 `componentSource` 就去掉。
5. 最后按 `plan.mjs` 列出的场景绑定旁白，录音都从场景第 0 帧放起。用 `bind_timed_voiceover` 时照抄它给的 `tailPaddingSeconds`，不然场景长度会变，和画面对不上。整份重交 `spec.json` 会冲掉旁白和写过的 `componentSource`，要重新放。
6. 换了录音，重存 `voice.json` 再跑一次。定稿时加 `--final`，按 1080p 写。

只改字或时长，改作品里组件的 `props.words`、`props.beats`，不用重新构建。
