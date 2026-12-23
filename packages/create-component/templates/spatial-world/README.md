# __DISPLAY_NAME__

一部能直接播的三维一镜到底：镜头跟着一个主角，从头到尾只走一条路，中途停下来读一行字，最后回到开场的样子。

把它改成你的片子，做法是**换一个世界**，镜头、光线、成像、字、倒影、影子和声音的做法都留着用。

## 先跑起来

```bash
node --import ./tools/ts.mjs tools/plan.mjs                  # 算出作品、旁白时间、该看哪几帧。不用装依赖，要 Node 22.18 以上
python3 sound/make_sound.py dist/cues.json dist/sound.wav    # 合成环境声，只用标准库
promptframe validate . && promptframe check .
```

要在自己电脑上实时看：`npm install`，再 `npx promptframe dev .`。`npm run build` 会清空 `dist/`，跑过它要把前两条重跑一遍。

## 哪些改，哪些不动

- **要改** `src/worlds/<你的世界>/`
  - `story.ts`：讲什么。分段和秒数、机位、天光、字、旁白、声音、颜色，全在这里。
  - `path.ts`：主角走哪条路，每样东西在每一刻演到哪一步。
  - `index.ts`：世界里有什么，长什么样。
- **改一行** `src/world.ts`：现在演哪个世界。
- **不用动** `src/stage/`（零件）、`src/spatial.ts`、`src/Component.tsx`、`src/schema.ts`、`tools/`、`sound/`。

自带两个世界，都能直接播，挑近的那个抄：

- `water`《一滴水的旅程》32 秒：云、湖、涟漪、等高线长成山、河、海。适合自然、地理、气候、流体。
- `city`《还亮着的灯》24 秒：窗、大街、楼群走到一起站成柱状图、天亮。只有三个文件，**大多数题材从它开始**。适合数据、机械、建筑、微观结构。

## 换成你的题材

1. **用一句话写出这条路**：谁是主角，从哪里出发，经过什么，在哪里停下来读字，怎么回到开头。相邻两段之间要说得出「前一个东西变成了后一个东西」。
2. 把 `src/worlds/city` 复制成 `src/worlds/<名字>`，`src/world.ts` 改成指向它。
3. 改 `story.ts`：先改 `beats`、`words`、`narration`，再改 `camera`、`light`。再跑一次 `plan.mjs`，它会指出对不上的地方。
4. 改 `path.ts`：主角的 `stops`，和每个动作从哪一段的百分之几演到百分之几。
5. 改 `index.ts`：用下面的零件把东西摆出来。先让每一段都有东西可看，再加细节。
6. 看图，改，再看。至少来回三轮，见「看图」。

### 三个例子

**机械剖面**：讲机械表为什么走得准。主角是一粒宝石反光。从表盘上的划痕出发，`surface` 里 `discard` 掉半边表壳，剖面里露出齿轮；镜头钻进齿轮之间，齿轮按齿数比转；停在摆轮上读「每小时 28800 次」；退出来，表壳合上，又是那块表盘。
用到：`createSolids` 画齿轮（`ExtrudeGeometry`，`metal: 1`），`createFloor` 当台面，`contact` 调到 0.9，`air.haze` 调到 0。

**微观结构**：讲冰为什么浮在水上。主角是一个水分子。从杯里一块冰的棱角钻进去，冰面变成一排排小球，中间留着六角形的空；冰化了，小球挤到一起，空没了；停下来读「结冰后，体积大约多出 9%」；小球重新排开，把冰顶出水面，还是那杯水。
用到：`createSolids` 画几千个球（两种颜色用 `vPick` 分），`createPoints` 做远处飘散的，`lens` 做包着它的那滴水，`air.disc`、`air.stars` 调到 0。

**城市数据**：就是自带的 `city`。换掉 `HOURS`、`FOCUS`、`words` 和旁白，就是另一组数据。想换成别的东西站成图表，改 `layout()`。

## 零件

都从 `src/stage/` 取，每个文件开头有用法。一律在 `build()` 里建好，在 `update(path, t)` 里按时间摆。

- `createSolids`：实体，画一个或几千个。带主光、影子、反射。表面花纹、发光、剖开写在 `surface` 里，里面有现成的 `noiseOn` 和 `bumped`，石头、金属的质感靠它们。
- `createShadow`：主光的影子。
- `createFloor`：会反光的地面、台面、路面。
- `createWater`：水面，直接用就是开阔的海。河、涟漪、结冰这些变化，传 `shape`、`ripple`、`paint`。
- `createSky`：背景，也当棚拍和微观世界的背景。
- `createWords`：立在世界里的字，一小行一大行。`samplePoint` 能取到笔画上的点。
- `createPoints`：一群光点从一处走到另一处。放进 `build()` 返回的 `front`，它们不会被实体挡住。
- `film()` 返回的 `lens`（会折射的水滴、玻璃珠）和 `volume`（云、烟）：例子在 `worlds/water`。
- `maths.ts`：`ease(a, b, t)` 是 t 从 a 走到 b 时由 0 变 1；`softEase` 起停更柔；`curve3` 把几个地点连成平滑的路；`seededRandom` 是每次都一样的随机。

## 四条规矩

- **每一帧只由时间决定**。不记上一帧，不用 `Date.now()`；随机一律用 `seededRandom`。渲染会从任意一帧开始。
- **镜头不断**。没有切换，没有黑场。换地方就让主角带过去，或者让眼前的东西变过去。
- **停下来再读字**。字出现时镜头几乎不动，至少停 3 秒。画面里一次只放一组字。
- **数据要真**。示例数据在字里写明是示例；用了真实数据，在旁白或字里带上来源。

## 看图

`plan.mjs` 会列出该看哪几帧。每一轮看三样：

1. 每段一帧：不看字，看得出讲的是什么吗？主角在不在画面里？
2. 每处交接的前、中、后：是接着演的，还是跳了一下？
3. 停下来那一帧：字清楚吗？字后面干净吗？

先用 1280x720 看，定下来再换 1080p。

常见的毛病和改法：

- 主角不见了：`camera` 的 `look` 离 `[0, 0, 0]` 太远；或者它被挡住了，把 `eye` 抬高，或让路线离开遮挡的东西。
- 画面发灰、没有层次：把 `light` 里 `zenith` 压暗，`sunColor` 加亮，`air.haze` 减小。
- 东西像塑料：在 `surface` 里用 `noiseOn` 加深浅、用 `bumped` 加起伏，`roughness` 拉开差别，`grade.contact` 加到 0.8。
- 主角发光却照不到旁边：把它的位置传进周围东西的 `surface`，见 `city` 里 `uLight` 的用法。
- 首尾接不上：`camera` 最后两行抄开场那两行，主角停的高度、身边东西的大小也和开场一样。
- 抢了主角的风头：把周围的东西变暗、变少或者沉下去，见 `city` 里图表身后的楼。
- 画面太空：近处放东西让镜头从旁边擦过，远处放东西让雾遮住一半。
- 看图很慢或超时：一次少取几帧。最费时的是大块东西一层挡一层，挡在后面看不见的就别摆；成百上千个的东西，每个控制在三百个三角面以内，细节交给 `noiseOn` 和 `bumped`。

## 放进作品

1. 上传 `dist/sound.wav`；构建组件，把返回的 `componentRef` 原样存成 `ref.json`。
2. 再跑 `plan.mjs`，末尾加 `--component ref.json --audio <声音的地址>`，把 `dist/spec.json` 整个交给 `set_spec`。
3. 看图，改到满意。
4. 按 `plan.mjs` 列出的场景和 `startOffsetFrames` 绑定旁白。这一步放最后：整份重交 `spec.json` 会把绑好的旁白冲掉，重交以后要再绑一次。
5. 真实语音比预估的长，就把长度填回 `story.ts` 的 `narration[].seconds` 再跑一次，它会指出哪一段要加时间。
6. 定稿时把作品的画面尺寸改成 1920x1080。

作品里只有一个世界，按旁白分成几个场景。场景之间不写 `transition`，画面就是连着的。
只改字或某一段的长短，改作品里这个组件的 `props.words`、`props.beats` 就行，不用重新构建。

`examples/spec.json` 是自带世界的完整作品，`examples/cues.json` 是它的声音时间表，可以对照着看。

## 声音

`story.ts` 的 `sound` 写了每种声音从哪一段的百分之几响到百分之几，时间改了声音会跟着走。风声跟着镜头的真实速度变大变小，旁白说话时环境声自动让开。
