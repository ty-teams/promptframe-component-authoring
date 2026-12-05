# __DISPLAY_NAME__

场景物件模板，在 `manifest.json` 的空间入口声明里编辑几何件、颜色和锚点位置。样例用两个不同深度的实体部件，并给底面和正面各留一个命名锚点。

```bash
npm install
npx promptframe dev .
npx promptframe check .
npx promptframe package . --out component.zip
```

选同一帧，把检查机位从 0° 调到 20°。样例预览同时保持物件姿态、焦距和拍摄距离，方便比较侧面和遮挡的变化。把检查通过的构建绑定到支持空间物件的宿主，由宿主取用几何和锚点声明。
