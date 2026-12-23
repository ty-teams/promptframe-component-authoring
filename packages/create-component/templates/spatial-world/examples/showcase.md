# 示例

- `spec.json`：空台面的完整作品，由 `node --import ./tools/ts.mjs tools/plan.mjs` 生成。把 `componentRef` 换成构建成功后返回的值，就能直接交给 `set_spec`。
- `cues.json`：同一次生成的声音时间表，交给 `sound/make_sound.py`。空台面没有声音，换成你的片子再跑。
- `showcase.json`：展示用的取样帧。需要时复制到 `src/showcase.json`，把 `defaultFrames` 改成 `plan.mjs` 列出的那几帧。
