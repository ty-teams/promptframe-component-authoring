# __DISPLAY_NAME__

`npm run dev` 打开音效预览。点击生成后可试听、看波形和下载 WAV。
`npx promptframe check . --target project_private_generation` 用同一输入合成两次，核对 48 kHz WAV 摘要。默认使用已安装的 Chrome，也可用 `PROMPTFRAME_CHROMIUM_EXECUTABLE` 指定本机 Chromium。

`src/audio.ts` 包含一次性短声和纯 JS 环境底噪。生成脚手架时用 `--audio-mode one_shot` 或 `--audio-mode track` 选择要导出的实现。

底噪可以省略 `events`。跟随节奏或动作的整轨可在 `src/preview-props.json` 提供事件，整轨模板带了两条示例。可选的 `seed` 接受 0 至 4294967295 的整数，省略时为 1。
