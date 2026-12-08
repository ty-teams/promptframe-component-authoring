# __DISPLAY_NAME__

场景物件模板。用 `src/spatial.ts` 的 `createSpatial` 给宿主的 Three 场景添加物件，在 `manifest.json` 登记入口和锚点名。样例包含底座和按帧转动的铰链，`face` 锚点跟随面板。

```bash
npm install
npx promptframe dev .
npx promptframe check .
npx promptframe package . --out component.zip
```

在本地选同一帧，把检查机位从 0° 调到 20°，对比侧面和遮挡。修改 `foldDegrees` 可以改变面板及锚点的位置。上传并等待构建成功后，在支持空间入口 v2 的宿主采用该精确版本。使用 `clock` 为每帧求值，让暂停定位和区间渲染从任意帧开始时得到相同姿态。
