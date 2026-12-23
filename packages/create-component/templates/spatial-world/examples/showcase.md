# 示例

- `spec.json`：自带世界《一滴水的旅程》的完整作品，由 `node --import ./tools/ts.mjs tools/plan.mjs` 生成。把 `componentRef` 换成构建成功后返回的值，就能直接交给 `set_spec`。
- `cues.json`：同一次生成的声音时间表，`python3 sound/make_sound.py examples/cues.json out.wav` 就能听到。
- `showcase.json`：展示用的取样帧，对应 900 帧预览。需要时复制到 `src/showcase.json`；换了题材，把 `defaultFrames` 改成 `plan.mjs` 列出的那几帧。
