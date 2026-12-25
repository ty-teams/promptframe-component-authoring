# 零件速查

照这一页就能开工，不用先读 `src/stage/`。要改某个零件时，再打开那一个文件。

## 改哪里

片子只在 `src/film/`：`story.ts` 写分段、字、旁白、声音、机位和光，`index.ts` 摆东西。`src/spatial.ts`、`Component.tsx`、`localHost.ts`、`schema.ts` 不用改也不用读。

```ts
export const world: World = {
  story, air,                                   // air: {haze, veil, disc, stars}，远处变灰、薄云、日轮、星星
  look: cinema({grade: studio, air}),
  createPath: timeline => ({timeline, cameraAt, lightAt, subjectAt}),   // 都是 (t 秒) => 值；后两个可以不写
  build(stage) {                                // stage: {three, seed, words, air, noise, slope}
    return {objects: [], front: [], update(path, t, height) {}, resize(width, height) {}, dispose() {}};
  },
};
```

- `V3` 是 `[x, y, z]`，y 朝上，镜头默认朝 -z 看。`cameraAt` 返回 `{eye, look, up, fov, shot?}`，fov 是竖直视角。
- `story`：`beats: {id, seconds, label}[]`，`words: {键: 字}`（在 `build` 里用 `stage.words.键` 读），`narration: {beat, offset, seconds, text}[]`，`sound`。
- 颜色都是线性值，可以大于 1；设计稿的颜色用 `hex('#RRGGBB')` 换。
- 场景里没有 three 的灯，`MeshStandardMaterial` 会全黑。实体用 `createSolids`，自己写就用 `ShaderMaterial`。

## 时间和镜头（timeline.ts）

- `createTimeline(story, changes) → {start, seconds, total, when}`：平台已经建好传进来。`timeline.when('段名', 0.5)` 是那一段走到一半的秒数，动作都用它定时，改了时长会一起顺延。
- `createRig(timeline, keys)`：连续镜头，速度不断。keys 每行 `{beat, at, eye, look, fov}`，两行写成一样就是停住。结果没有 `up`，要再交给 `follow`。
- `follow(timeline, rig, subjectAt) → {eye, look, up, fov}`：镜头跟着主角，机位表按相对主角的偏移写。主角不动就传 `() => [0, 0, 0]`。
- `createShots(timeline, shots, fps)`：到点硬切。每行 `{beat, at, from: {eye, look, fov}, to?, up?}`，写了 to 就匀速推过去。
- `createDaylight(timeline, keys, azimuth)`：得到 `lightAt`。每行 `{beat, at, sun, sunColor, zenith, horizon, glow, fog}`，sun 是高度角。灯不变就让 `lightAt` 返回同一个值。
- `sunAt(height, azimuth)`：角度换方向。自己写 `lightAt` 时 sun 填它，长度必须是 1。

三张表里的行都要按时间先后排，不能同时，否则报错。

## 动作（maths.ts）

- `ease(a, b, x)`：x 从 a 走到 b 时由 0 变 1。`softEase(a, b, x)` 起停更柔。
- `mix(a, b, t)`、`mix3(a, b, t)`、`add(a, b)`、`scale(a, s)`、`clamp01(x)`：插值和向量。
- `curve3(times, values)`：几个地点连成平滑的路。`seededRandom(seed)`：每次都一样的随机，在 `build` 里取好，别在 `update` 里取。

## 东西

除了光点，都返回 `mesh` 和 `dispose`：mesh 放进 `objects`，dispose 在最后调用。

- `createSolids(stage, {geometry, color, count, roughness, metal, surface, declare, uniforms, thin, pick}) → {mesh, uniforms, place, commit, dispose}`：一个或几千个实体，只有前两项必填。`place(第几个, 位置, 大小, 转角)` 摆放，动了就 `commit()`。叶子、纸这类薄片传 `thin: true`。
- `createShadow(stage, casters, {center, reach, size}) → {mesh, cover, refresh, dispose}`：主光的影子。`cover(floor, 东西)` 写明谁接影子，`refresh()` 每帧调一次。reach 框得越小影子越细。
- `createFloor(stage, {color, wet, rough, height, declare, surface, uniforms}) → {mesh, uniforms, setSize, dispose}`：带倒影的地面。
- `createWater(stage, {deep, shallow, shape, ripple, paint, declare, uniforms}) → {mesh, uniforms, setSize, dispose}`：水面，y = 0。`shape: 'open = 0.;'` 是静水，不写就是海。
- `createSky(three, noise, air)`：天空和背景，传 `stage.noise, stage.air`。没有它，背景是黑的。
- `createPoints(stage, {count, color, size, place, drift, stagger}) → {points, update, dispose}`：光点从一处走到另一处，`place: (i, random) => ({from, to})`。`points` 放进 `front`；每帧 `update({travel, alpha, height})`。
- `createPicture(stage, {haze, veil, disc, stars}) → {mesh, texture, stage, add, shoot, resize, dispose}`：把另一组东西用另一台镜头拍成会动的贴图，做屏幕、窗外和转场。里面的东西用返回的 `stage` 建，`add(...mesh)` 放进去，每帧 `shoot(机位, 光, t)`，`resize` 要接上；自己的材质读 `texture`。
- `createCover(stage, {uniforms, declare, glsl}) → {mesh, dispose}`：盖满画面的一层，在 glsl 里按 `vUv` 给 `color` 赋值，透明处露出世界。

转场怎么做，看 `src/samples/transitions/README.md`。

地面和水面的 `setSize` 必须接到 `resize`，否则倒影是糊的。两者各要把世界多画一遍，通常只用一个。

`surface` 是一段 GLSL。实体里能改 `albedo rough metal glow n`，能读 `vLocal vSize vWorld vPick uTime`；质感靠 `vec4 g = noiseOn(vWorld*.4, n);` 和 `n = bumped(n, vWorld*.4, .02);`。地面里能改 `albedo wet rough glow`，能读 `p`（地面坐标）`vWorld uTime uNoise`。GLSL 的小数要写成 `1.`。

## 字

- `createText(three, {text, size, color, weight, family, align, spacing, lineHeight, fit, sharp}) → {mesh, width, height, show, wipe, dispose}`：前三项必填。family 是 `sans` 或 `serif`；fit 是最宽多少，超了自动缩小；`show(0~1)` 是透明度，`wipe(0~1)` 从左往右露出来。
- `createPage(three, {behind}) → {group, add, block, follow, dispose}`：贴在画面上的版面，按 1280×720 像素写。`add(字, x, 基线y)`、`block(颜色, x, y, 宽, 高)`；每帧 `page.follow(path.cameraAt(t))`，漏了字就不在画面里。放进 objects 的是 `group`。整页底色另建一页 `behind: true`，压在世界后面。

印在世界里的字，一个字号单位等于一个世界单位，要把 mesh 缩小，例如 `mesh.scale.setScalar(.01)`。

## 成像

- `cinema({grade, air, extras})`：三维画面用它。从 `studio` 改：`exposure 1、bloom .07、vignette .16、grain .008、saturation 1、shutter .4、contact .8、rays 0、tone .3`。
- `plain()`：颜色原样显示，给平面版面用。

## 声音

`story.sound = {layers, hits, sprinkles, pads}`，时刻都写成 `['段名', 0~1]`：

- `layers`：`{kind, from, to, gain, follow?}`，kind 有 wind stream waves rumble hum rain air；follow 让它随镜头变响。
- `hits`：`{kind, at, gain}`，kind 有 splash drop thud chime click whoosh knock slide drum paper pluck。
- `sprinkles`：`{kind, from, to, perSecond, gain}`，kind 有 sparkle bubbles ticks。`pads`：`{from, to, notes, gain}`，notes 单位 Hz。

## 跑起来、看图、打包

1. `node --import ./tools/ts.mjs tools/plan.mjs`：每次改了时间、旁白、机位就跑。它写出 `dist/spec.json`、`dist/cues.json`，列出该看哪几帧，并指出旁白太挤、机位突跳。要 Node 22.18 以上。
2. `python3 sound/make_sound.py dist/cues.json dist/sound.wav`。
3. `npx promptframe dev .` 本地预览；`npm run build` 查类型并打包，会清空 `dist/`，之后重跑前两步。
4. 构建组件后用 `--component ref.json --audio <地址>` 再跑一次 `plan.mjs`，交作品的步骤见 README。

## 竖屏

默认是横屏，要改四处：`src/stage/page.ts` 的 `WIDTH`、`HEIGHT` 换成 720、1280；`tools/plan.mjs` 里 `meta` 的宽高对调；`src/preview-props.json` 的宽高；`manifest.json` 的 `supportedAspectRatios` 加上 `"9:16"`。fov 是竖直视角，同一个机位左右只剩三成，主角要放中间，镜头退后或加大 fov。
