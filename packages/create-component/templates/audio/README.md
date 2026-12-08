# __DISPLAY_NAME__

`npm run dev` 打开音效预览。点击生成后可试听、看波形和下载 WAV。
`npx promptframe check . --target project_private_generation` 用同一输入合成两次，核对 48 kHz WAV 摘要。默认使用已安装的 Chrome，也可用 `PROMPTFRAME_CHROMIUM_EXECUTABLE` 指定本机 Chromium。

`src/audio.ts` 包含一次性短声和纯 JS 环境底噪。生成脚手架时用 `--audio-mode one_shot` 或 `--audio-mode track` 选择要导出的实现。
