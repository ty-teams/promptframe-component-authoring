# 跨尺度样例

两种一口气走很多倍的镜头，每种一个文件，不到 10 秒。**先看这一页**，要抄哪一段再去翻文件：里面大半是场景的造型和材质，和镜头无关。

想看哪个，把 `src/world.ts` 的路径换成 `'./samples/zoom/pull'` 这样，再跑 `plan.mjs`。

- **`pull.ts` 从一件东西一路拉远**：桌上的灯、栈桥、小岛、群岛、整颗星球，一百多万倍。适合讲一件小事在多大的世界里，或者从结果退回全局。倒过来写机位表就是一路推近。
- **`nest.ts` 一层套一层往里钻**：六个小世界，一个装在另一个里面。适合讲层层拆开、越看越深：机器里的零件，概念里的概念。

只是走近几倍、几十倍，用普通机位表就行，不用这一套。

## 三步怎么接

镜头几乎不动，由世界缩放来迎它。拉远：

```ts
const rig = createLogRig(timeline, camera);            // 1. 机位表照旧写，坐标用真实大小：eye: [0, 4e5, 9e5]
return {timeline, lightAt, rig, cameraAt: rig.cameraAt};   // 2. 放进 createPath 的返回值
path.rig.place(t, everything);                         // 3. 东西都装进 everything 这个 Group，update 里摆它
```

往里钻，每层一个 Group，都按半径 1 左右搭，`holes` 写下一层放在自己的哪里：

```ts
const nest = createNest({size: 0.25, turn: 12, holes, depthAt: curve([0, 6, 8], [0, 4, 4]), camera: () => ({eye: [0, 0.1, 0.9], look: [0, 0, 0], fov: 40})});
groups.forEach((group, i) => path.nest.place(t, group, i));
```

## 容易踩的

- **先冲后停**。中间一直快，最后留两秒停稳；每一层至少露面半秒，不然看不出是什么。
- **主角要一直认得出**。远到看不见时，用一颗同色的光点替它亮着，见 `pull.ts` 的 `spark`；别让太阳的反光压在它上面。
- **雾、影子按画面里的大小写**。镜头到主角的距离一直是 1，所以影子的 `reach` 用 1 上下，`haze` 也按这个距离写。
- **花纹跟着东西走**。用 `ownNoise`、`ownBump`，好几块连成一片用 `homeNoise`、`homeBump`，`vSize` 除以 `vUnit`；用 `vWorld` 写的会在表面滑动。
- **远了会闪、会重复**。细花纹用 `fadeDetail`、`stripe` 化开，再由更大的一层接上，见 `pull.ts` 的 `layer`。
- **自己包一层 `cameraAt` 时**，第二个参数 `seenFrom` 也要传下去，不然没有运动模糊。
- **竖屏**左右窄，结尾要再退远一些，见 `pull.ts` 的 `narrow`。
