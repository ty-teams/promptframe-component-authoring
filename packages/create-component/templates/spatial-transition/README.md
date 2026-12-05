# __DISPLAY_NAME__

空间转场模板，使用前幕和后幕两幅画面合成同一帧。默认样例为从左到右的擦除转场，可通过 `curve` 调整进度曲线。

```bash
npm install
npx promptframe dev .
npx promptframe check .
npx promptframe package . --out component.zip
```

本地预览的两张校准画面与正式宿主的前后幕分别走相同的合成函数。定位第 0 帧、中间帧和第 89 帧，检查两端完整、交界可见。正常私用链从目标项目的有权上传和构建状态取得锁版引用。仅在目标宿主支持该空间转场入口时采用。
