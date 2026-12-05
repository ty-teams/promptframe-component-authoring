# __DISPLAY_NAME__

动作与运镜模板。编辑 `manifest.json` 中的归一化关键帧。在支持这一入口的宿主里，通过对象或机位绑定与时长使用同一条动作。用 `--motion-target camera` 创建以具名主体为中心的绕飞版本。

```bash
npm install
npx promptframe dev .
npx promptframe check .
npx promptframe package . --out component.zip
```

物件样例在侧视预览里显示倒牌到地面的接触帧。调整时长后，接触帧与姿态按同一时轴移动；更换主体标识仍可使用原动作。在作品中把接触事件连接到有权使用的音效，试听定位与区间导出的落点。
