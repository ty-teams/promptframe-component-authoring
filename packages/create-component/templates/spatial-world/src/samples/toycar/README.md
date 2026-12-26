# 玩具车：现成的模型怎么拍得好看

10 秒。贴着车灯起，绕到侧面，一道灯管从车头扫到车尾，退开看全，车灯亮起来。

想看：先取模型（1.1 MB，没跟着工程一起带），再把 `src/world.ts` 的路径换成 `'./samples/toycar'`，跑 `plan.mjs`。

```bash
curl -L -o public/toycar.glb https://raw.githubusercontent.com/ty-teams/promptframe-component-authoring/main/examples/models/toycar.glb
```

- **漆和电镀照见什么，就是什么颜色**。空房间里它们是一块死黑。这里在车周围想象了一间灯房：头顶和侧墙各一条长柔光箱，车前立一块，再加一道会走的门形灯管。`index.ts` 的 `LAMPS` 只算“这个反光方向照见哪盏灯”，不真的摆灯。
- **灯条顺着车身走**，照出来的亮线才会沿着腰线拉长，把形状勾出来。
- **灯管和台面用同一个位置**（`uTube`），光扫到哪，台面那一块就跟着亮。
- **先看局部再看全貌**。开头只有一只车灯和保险杠，背景虚掉；车灯留到最后才亮，结尾才有事发生。

## 模型来源

`toycar.glb` 改自 Khronos Group 的 glTF-Sample-Assets 里的 Toy Car（`github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/ToyCar`），许可 CC0 1.0。作者 Guido Odendahl（车模）、Eric Chadwick（材质扩展和场景）。改动：去掉了布料和相机，减面，贴图缩到 1024 并存成 WebP。
